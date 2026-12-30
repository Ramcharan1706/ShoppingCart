import type { ShopDatabase } from "./db";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";

export type AuthSettings = {
  DB?: ShopDatabase;
  ADMIN_EMAIL?: string;
  ADMIN_USER_ID?: string;
  NEON_AUTH_BASE_URL?: string;
  DATABASE_URL?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
};
type Identity = {
  uid: string;
  email: string;
  phone: string;
  admin: boolean;
  role: "guest" | "customer" | "admin" | "owner";
  emailVerified: boolean;
  phoneVerified: boolean;
};
const empty: Identity = {
  uid: "",
  email: "",
  phone: "",
  admin: false,
  role: "guest",
  emailVerified: false,
  phoneVerified: false,
};
const now = () => Math.floor(Date.now() / 1000);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const phoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s()-]/g, "").replace(/^\+91/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/));
const newPassword = z.string().min(8).max(128);
const adminEmail = (e: AuthSettings) =>
  e.ADMIN_EMAIL?.trim().toLowerCase() || "";
// Neon managed authentication is the only account provider.
const providerUrl = (e: AuthSettings) =>
  (e.NEON_AUTH_BASE_URL || "").trim().replace(/\/$/, "");
const providerId = (e: AuthSettings) => digest(providerUrl(e));
const providerUserId = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
export const managedConfigured = (e: AuthSettings) =>
  /^https:\/\/[a-z0-9.-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech\/[A-Za-z0-9_-]+\/auth$/.test(providerUrl(e));
export function authMode(e: AuthSettings): "managed" | "disabled" {
  return managedConfigured(e) ? "managed" : "disabled";
}
export const adminConfigured = (e: AuthSettings) =>
  managedConfigured(e) && emailSchema.safeParse(adminEmail(e)).success &&
  providerUserId.safeParse(e.ADMIN_USER_ID).success;
// An email alone is not a reserved admin identity: the first verified signup
// must be possible before the provider user ID exists.
const reservedAdmin = (e: AuthSettings, email: string, id?: string) =>
  !!e.ADMIN_USER_ID && (email === adminEmail(e) || id === e.ADMIN_USER_ID);
const managedUid = (e: AuthSettings, id: string) =>
  "neon:" + digest(providerUrl(e) + ":" + id);
const ownerTag = (e: AuthSettings) => digest(adminEmail(e) + "\0" + providerUrl(e) + ":" + e.ADMIN_USER_ID);
export const mailConfigured = (e: AuthSettings) =>
  !!(e.RESEND_API_KEY && e.MAIL_FROM);
const tokenFrom = (r: Request) =>
  /(?:^|;\s*)swathi_session=([\w-]{43})(?:;|$)/.exec(
    r.headers.get("cookie") || "",
  )?.[1] || "";
function cookie(r: Request, token: string, maxAge: number) {
  const local = new URL(r.url);
  const insecureLocal =
    local.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(local.hostname);
  return (
    "swathi_session=" +
    token +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    maxAge +
    (insecureLocal ? "" : "; Secure")
  );
}
const reply = (body: unknown, status = 200, setCookie?: string) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(setCookie ? { "Set-Cookie": setCookie } : {}),
    },
  });
const error = (message: string, status = 400) =>
  reply({ error: message }, status);
export async function identity(r: Request, e: AuthSettings): Promise<Identity> {
  const token = tokenFrom(r),
    db = e.DB;
  if (!db || !token) return empty;
  const session = await db
    .prepare(
      "SELECT uid,admin_tag FROM auth_sessions WHERE token=$1 AND expires>$2",
    )
    .bind(digest(token), now())
    .first<{ uid: string; admin_tag: string | null }>();
  if (!session) return empty;
  if (authMode(e) !== "managed") return empty;
  return managedIdentity(e, session);
}
async function begin(r: Request, e: AuthSettings, uid: string, privilegedTag: string | null) {
  const db = e.DB!, token = random(), maxAge = privilegedTag ? 3600 * 4 : 3600 * 12;
  const old = tokenFrom(r);
  await db.batch([
    db
      .prepare("DELETE FROM auth_sessions WHERE expires<=$1 OR token=$2")
      .bind(now(), old ? digest(old) : ""),
    db
      .prepare(
        "INSERT INTO auth_sessions(token,uid,expires,admin_tag) VALUES($1,$2,$3,$4)",
      )
      .bind(digest(token), uid, now() + maxAge, privilegedTag),
  ]);
  return reply({ ok: true }, 200, cookie(r, token, maxAge));
}
export async function throttle(
  db: ShopDatabase,
  r: Request,
  action: string,
  identifier: string,
  limit = 8,
) {
  const t = now(),
    expires = t + 900;
  const keys = [
    ["id:" + identifier, limit],
    ["ip:" + (r.headers.get("cf-connecting-ip") || "local"), 100],
  ] as const;
  for (const [s, max] of keys) {
    const q = await db
      .prepare(
        "INSERT INTO auth_rate(id,count,expires) VALUES($1,1,$2) ON CONFLICT(id) DO UPDATE SET count=CASE WHEN auth_rate.expires<=$3 THEN 1 ELSE auth_rate.count+1 END,expires=CASE WHEN auth_rate.expires<=$4 THEN excluded.expires ELSE auth_rate.expires END RETURNING count",
      )
      .bind(digest(action + ":" + s), expires, t, t)
      .first<{ count: number }>();
    if (!q || q.count > max) return false;
  }
  await db.prepare("DELETE FROM auth_rate WHERE expires<=$1").bind(t).run();
  return true;
}
// Never log the exception message, stack, credentials, request body or user identity.
// The stage and recognized error category are enough to diagnose production failures.
type AuthStage = "REQUEST" | "RATE" | "PROVIDER" | "CONTACT" | "PROFILE" | "RESET";
class AuthBackendFailure extends Error {
  constructor(readonly reference: string) {
    super("Account backend failure");
  }
}
function backendReference(stage: AuthStage, cause: unknown) {
  const raw = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  const code = typeof raw === "string" && /^[0-9A-Z]{5}$/.test(raw) ? raw : undefined;
  const kind = cause instanceof Error && /^(TimeoutError|AbortError)$/.test(cause.name)
    ? "TIMEOUT" : undefined;
  return ["AUTH", stage, code || kind].filter(Boolean).join("-");
}
async function authStep<T>(stage: AuthStage, execute: () => Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (cause) {
    if (cause instanceof AuthBackendFailure) throw cause;
    throw new AuthBackendFailure(backendReference(stage, cause));
  }
}
export function authBackendReference(cause: unknown) {
  const reference = cause instanceof AuthBackendFailure ? cause.reference : backendReference("REQUEST", cause);
  console.error("Swathi account service failure", { reference });
  return reference;
}
export async function auth(
  action: string,
  body: unknown,
  r: Request,
  e: AuthSettings,
) {
  const db = e.DB!;
  if (action === "logout") {
    if (tokenFrom(r))
      await db
        .prepare("DELETE FROM auth_sessions WHERE token=$1")
        .bind(digest(tokenFrom(r)))
        .run();
    return reply({ ok: true }, 200, cookie(r, "", 0));
  }
  if (authMode(e) === "disabled")
    return error(
      "Account service is not configured. Please contact support.",
      503,
    );
  try {
    return await managedAuth(action, body, r, e);
  } catch (cause) {
    if (cause instanceof z.ZodError || cause instanceof SyntaxError) throw cause;
    return error("Account service temporarily unavailable (" + authBackendReference(cause) + ").", 503);
  }
}

type ManagedUser = {
  uid: string;
  provider: string;
  provider_id: string;
  email: string;
  phone: string;
  phone_verified: number;
  verified_at: string | null;
};
const externalUser = z.object({
  id: providerUserId,
  email: emailSchema,
  emailVerified: z.boolean(),
  name: z.string().optional(),
});
type ExternalUser = z.infer<typeof externalUser>;
type AdminGrant = { uid: string; email: string; grant_id: string };
const grantTag = (e: AuthSettings, grant: AdminGrant) =>
  "delegated-admin-v1:" + digest(ownerTag(e) + "\0" + grant.uid + "\0" + grant.email + "\0" + grant.grant_id);

async function activeGrant(e: AuthSettings, uid: string, email: string) {
  if (!adminConfigured(e)) return null;
  return e.DB!.prepare(
    "SELECT uid,email,grant_id FROM shop_admin_access WHERE uid=$1 AND provider=$2 AND email=$3 AND owner_tag=$4 AND revoked_at IS NULL",
  ).bind(uid, providerId(e), email, ownerTag(e)).first<AdminGrant>();
}
async function managedIdentity(
  e: AuthSettings,
  session: { uid: string; admin_tag: string | null },
): Promise<Identity> {
  const c = await e
    .DB!.prepare("SELECT * FROM managed_users WHERE uid=$1 AND provider=$2")
    .bind(session.uid, providerId(e))
    .first<ManagedUser>();
  if (!c || c.uid !== managedUid(e, c.provider_id)) return empty;
  const isOwner = adminConfigured(e) && c.provider_id === e.ADMIN_USER_ID && c.email === adminEmail(e);
  const common = { uid:c.uid, email:c.email, phone:c.phone, emailVerified:true, phoneVerified:!!c.phone_verified };
  if (session.admin_tag) {
    // The legacy pinned administrator becomes Owner without changing its Cloudflare secrets.
    if (isOwner && session.admin_tag === ownerTag(e))
      return { ...common, admin:true, role:"owner" };
    if (reservedAdmin(e,c.email,c.provider_id) || !c.verified_at) return empty;
    // Only sessions minted after password sign-in with a live grant can use admin APIs.
    // Revoked/reissued grants and older unverified-session tags are never accepted.
    if (!session.admin_tag.startsWith("delegated-admin-v1:")) return empty;
    const grant = await activeGrant(e,c.uid,c.email);
    if (!grant || session.admin_tag !== grantTag(e,grant)) return empty;
    return { ...common, admin:true, role:"admin" };
  }
  // Existing customer sessions cannot gain privileges when a grant is added.
  if (isOwner || reservedAdmin(e,c.email,c.provider_id)) return empty;
  return { ...common, admin:false, role:"customer" };
}

const accessRequest = z.discriminatedUnion("action",[
  z.object({action:z.literal("list")}).strict(),
  z.object({action:z.literal("grant"),email:emailSchema}).strict(),
  z.object({action:z.literal("revoke"),uid:z.string().regex(/^neon:[a-f0-9]{64}$/),grantId:z.string().uuid()}).strict(),
]);
export async function manageAdminAccess(body: unknown, request: Request, e: AuthSettings, who: Identity) {
  if (who.role !== "owner" || !who.emailVerified || !adminConfigured(e) ||
      who.uid !== managedUid(e,e.ADMIN_USER_ID!) || who.email !== adminEmail(e))
    return error("Only the owner can manage administrator access.",403);
  const db=e.DB!, input=accessRequest.parse(body);
  if (input.action !== "list" && !(await throttle(db,request,"admin-access",who.uid,30)))
    return error("Too many access changes. Try again in 15 minutes.",429);
  if (input.action === "grant") {
    if (input.email === who.email) return error("This account is already the owner.");
    // verified_at is written only after Neon accepts a verified password login.
    const {results:users}=await db.prepare(
      "SELECT uid,provider_id,email,verified_at FROM managed_users WHERE provider=$1 AND email=$2 AND verified_at IS NOT NULL LIMIT 2"
    ).bind(providerId(e),input.email).all<Pick<ManagedUser,"uid"|"provider_id"|"email"|"verified_at">>();
    if (users.length !== 1) return error("Ask this person to register, verify their email and sign in once on the updated store.",409);
    const target=users[0];
    if(target.uid !== managedUid(e,target.provider_id) || reservedAdmin(e,target.email,target.provider_id))
      return error("This account cannot be granted admin access.",409);
    // A new grant ID cannot revive a session issued before a revocation.
    await db.prepare(
      "INSERT INTO shop_admin_access(uid,provider,email,grant_id,owner_tag,granted_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(uid) DO UPDATE SET provider=excluded.provider,email=excluded.email,grant_id=excluded.grant_id,owner_tag=excluded.owner_tag,granted_at=excluded.granted_at,revoked_at=NULL WHERE shop_admin_access.revoked_at IS NOT NULL OR shop_admin_access.owner_tag<>excluded.owner_tag OR shop_admin_access.email<>excluded.email OR shop_admin_access.provider<>excluded.provider"
    ).bind(target.uid,providerId(e),target.email,crypto.randomUUID(),ownerTag(e),new Date().toISOString()).run();
  } else if(input.action === "revoke") {
    // Only the matching current grant may be revoked; no account or commerce data is deleted.
    const updated = await db.prepare(
      "UPDATE shop_admin_access SET revoked_at=$1 WHERE uid=$2 AND grant_id=$3 AND owner_tag=$4 AND provider=$5 AND revoked_at IS NULL"
    ).bind(new Date().toISOString(),input.uid,input.grantId,ownerTag(e),providerId(e)).run();
    if(!updated.meta.changes) return error("Access changed. Refresh the administrator list.",409);
  }
  const {results:admins}=await db.prepare(
    "SELECT uid,email,grant_id AS \"grantId\",granted_at AS \"grantedAt\" FROM shop_admin_access WHERE owner_tag=$1 AND provider=$2 AND revoked_at IS NULL ORDER BY granted_at DESC"
  ).bind(ownerTag(e),providerId(e)).all<{uid:string;email:string;grantId:string;grantedAt:string}>();
  return reply({owner:{email:who.email},admins});
}
type ProviderResponse = {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
};
async function provider(
  e: AuthSettings, r: Request, path: string, body: unknown,
): Promise<ProviderResponse> {
  if (!managedConfigured(e)) throw Error("auth config");
  const response = await authStep("PROVIDER", () => fetch(providerUrl(e) + "/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: new URL(r.url).origin },
    body: JSON.stringify(body),
    // Workers accepts only "follow" or "manual". Never forward credentials on redirects.
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  }));
  if (response.status >= 300 && response.status < 400) {
    throw new AuthBackendFailure("AUTH-PROVIDER-REDIRECT");
  }
  let data: Record<string, unknown> = {};
  try { const parsed = await response.json(); if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>; } catch { /* never trust non-JSON */ }
  return { ok: response.ok, status: response.status, data };
}
function providerConfigurationError(res: ProviderResponse) {
  if (!res.ok && ["INVALID_ORIGIN", "MISSING_ORIGIN", "MISSING_OR_NULL_ORIGIN"].includes(String(res.data.code))) {
    console.warn("Swathi auth provider rejected the request origin", { reference: "AUTH-ORIGIN" });
    return error("Account service configuration error (AUTH-ORIGIN). Ask the store to add its website to Neon trusted domains.", 503);
  }
  if (!res.ok && ["SIGN_UP_DISABLED", "EMAIL_AND_PASSWORD_DISABLED"].includes(String(res.data.code))) {
    console.warn("Swathi auth provider disabled account access", { reference: "AUTH-DISABLED" });
    return error("Account service configuration error (AUTH-DISABLED). Ask the store to enable email and password authentication.", 503);
  }
  if (res.status === 429) return error("Too many attempts. Please wait and try again.",429);
  return null;
}
function authenticatedUser(result: ProviderResponse): ExternalUser | null {
  const user = externalUser.safeParse(result.data.user);
  return result.ok && user.success ? user.data : null;
}
async function managedBegin(r: Request, e: AuthSettings, user: ExternalUser) {
  const pinnedOwner =
    adminConfigured(e) &&
    user.id === e.ADMIN_USER_ID &&
    user.email === adminEmail(e);
  const isOwner = pinnedOwner && user.emailVerified;
  if (!user.emailVerified)
    return error("Verify your email before signing in.",403);
  if (!isOwner && reservedAdmin(e, user.email, user.id))
    return error("Administrator identity is not configured correctly.", 403);
  const db = e.DB!,
    uid = managedUid(e, user.id);
  const name = z
    .string()
    .trim()
    .min(1)
    .max(80)
    .safeParse(user.name);
  const contact = await db.prepare("SELECT phone FROM signup_contacts WHERE provider=$1 AND provider_id=$2").bind(providerId(e), user.id).first<{phone:string}>();
  const phone = phoneSchema.safeParse(contact?.phone);
  // First login provisions the shop profile. Provider metadata is display data only.
  // Unverified mobile numbers do not reserve a mobile sign-in identifier.
  await db.batch([
    db
      .prepare(
        "INSERT INTO accounts(uid,email,name,created) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
      )
      .bind(
        uid,
        user.email,
        isOwner ? "Owner" : name.success ? name.data : "Customer",
        new Date().toISOString(),
      ),
    db
      .prepare(
        "INSERT INTO managed_users(uid,provider,provider_id,email,phone,verified_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(uid) DO UPDATE SET email=excluded.email,verified_at=excluded.verified_at",
      )
      .bind(
        uid,
        providerId(e),
        user.id,
        user.email,
        phone.success ? phone.data : "",
        new Date().toISOString(),
      ),
    db.prepare("UPDATE accounts SET email=$1 WHERE uid=$2").bind(user.email, uid),
  ]);
  const grant = isOwner ? null : await activeGrant(e,uid,user.email);
  return begin(r,e,uid,isOwner ? ownerTag(e) : grant ? grantTag(e,grant) : null);
}
const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6,10}$/);
async function managedAuth(
  action: string, body: unknown, r: Request, e: AuthSettings,
) {
  const db = e.DB!;
  if (action === "register") {
    const input = z.object({ name:z.string().trim().min(1).max(80), email:emailSchema, phone:phoneSchema, password:newPassword }).parse(body);
    if (!(await authStep("RATE", () => throttle(db,r,"register",input.email,5)))) return error("Too many attempts. Try again in 15 minutes.",429);
    if (reservedAdmin(e, input.email)) return error("Unable to create account. Please sign in.",409);
    const res=await provider(e,r,"sign-up/email",{name:input.name,email:input.email,password:input.password});
    const configError = providerConfigurationError(res);
    if (configError) return configError;
    const user=authenticatedUser(res);
    // The provider must require email verification before issuing a session.
    if(!res.ok || !user || user.email!==input.email || user.emailVerified || res.data.token) {
      const reference = res.ok ? "AUTH-PROVIDER-RESPONSE" : "AUTH-PROVIDER-HTTP-" + res.status;
      console.warn("Swathi signup rejected", { reference });
      return error("Unable to complete registration. Check email verification configuration (" + reference + ").",res.status===429?429:400);
    }
    await authStep("CONTACT", () => db.prepare("INSERT INTO signup_contacts(provider,provider_id,phone) VALUES($1,$2,$3) ON CONFLICT DO NOTHING").bind(providerId(e),user.id,input.phone).run());
    return reply({ok:true,verificationRequired:true,message:"Check your email for the confirmation code."});
  }
  if(action==="login"){
    const {identifier,password}=z.object({identifier:z.string().trim().min(1).max(254),password:z.string().min(1).max(128)}).parse(body);
    const email=emailSchema.safeParse(identifier);
    if(!(await authStep("RATE", () => throttle(db,r,"login",identifier.toLowerCase())))) return error("Too many attempts. Try again in 15 minutes.",429);
    if(!email.success) return error("Sign in using your email and password.",401);
    const res=await provider(e,r,"sign-in/email",{email:email.data,password});
    const configError = providerConfigurationError(res);
    if (configError) return configError;
    if (res.status >= 500) {
      const reference = "AUTH-PROVIDER-HTTP-" + res.status;
      console.warn("Swathi signin provider unavailable", { reference });
      return error("Account service temporarily unavailable (" + reference + ").", 503);
    }
    const user=authenticatedUser(res);
    if(!user || user.email!==email.data || typeof res.data.token!=="string" || !res.data.token) return error("Invalid email or password, or email not verified.",401);
    return authStep("PROFILE", () => managedBegin(r,e,user));
  }
  if(["confirm","resend","forgot","reset"].includes(action)){
    const {email}=z.object({email:emailSchema}).parse(body);
    if(!(await authStep("RATE", () => throttle(db,r,action,email,action==="forgot"||action==="resend"?4:8)))) return error("Too many attempts. Try again in 15 minutes.",429);
    if(action==="resend"||action==="forgot"){
      if(action==="resend" || !reservedAdmin(e,email)){
        const res=await provider(e,r,action==="resend"?"email-otp/send-verification-otp":"email-otp/request-password-reset",action==="resend"?{email,type:"email-verification"}:{email});
        const configError=providerConfigurationError(res);
        if(configError) return configError;
        if(!res.ok && (res.status>=500||res.status===422||res.status===403)) return error("Email service unavailable. Check email delivery settings.",503);
      }
      return reply({ok:true,message:"If the account is eligible, a code will arrive by email."});
    }
    if(action==="reset" && reservedAdmin(e,email)) return error("Administrator recovery is managed separately.",403);
    const {code}=z.object({code:codeSchema}).parse(body);
    if(action==="confirm"){
      const res=await provider(e,r,"email-otp/verify-email",{email,otp:code});
      if(!res.ok || res.data.status===false) return error("Invalid or expired email code.");
      // Verification never grants privileges; require a fresh password sign-in.
      return reply({ok:true,signInRequired:true,message:"Email verified. Sign in with your password."});
    }
    const password=z.object({password:newPassword}).parse(body).password;
    const res=await provider(e,r,"email-otp/reset-password",{email,otp:code,password});
    if(!res.ok || res.data.success===false || res.data.status===false) return error("Invalid or expired recovery code.");
    await authStep("RESET", () => db.prepare("DELETE FROM auth_sessions WHERE uid IN (SELECT uid FROM managed_users WHERE provider=$1 AND email=$2)").bind(providerId(e),email).run());
    return reply({ok:true},200,cookie(r,"",0));
  }
  return error("Unknown action.",404);
}
