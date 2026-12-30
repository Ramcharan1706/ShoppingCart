import type { ShopDatabase } from "./db";
import { pbkdf2, randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export type AuthSettings = {
  DB?: ShopDatabase;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD_HASH?: string;
  ADMIN_USER_ID?: string;
  AUTH_MODE?: string;
  REQUIRE_EMAIL_VERIFICATION?: string;
  NEON_AUTH_BASE_URL?: string;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  DATABASE_URL?: string;
  OPEN_CHECKOUT?: string;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
};
type Credential = {
  uid: string;
  email: string;
  phone: string;
  password: string;
  email_verified: number;
  phone_verified: number;
};
type Identity = {
  uid: string;
  email: string;
  phone: string;
  admin: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
};
const empty: Identity = {
  uid: "",
  email: "",
  phone: "",
  admin: false,
  emailVerified: false,
  phoneVerified: false,
};
const now = () => Math.floor(Date.now() / 1000);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("base64url");
const rounds = 600000;
const hashFormat = /^pbkdf2-sha256\$600000\$[a-f0-9]{32}\$[a-f0-9]{64}$/;
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    pbkdf2(
      password,
      Buffer.from(salt, "hex"),
      rounds,
      32,
      "sha256",
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  return [
    "pbkdf2-sha256",
    rounds,
    salt,
    (await derive(password, salt)).toString("hex"),
  ].join("$");
}
async function passwordMatches(password: string, hash: string) {
  const valid = hashFormat.test(hash);
  const [, , salt, key] = valid
    ? hash.split("$")
    : ["", "", "0".repeat(32), "0".repeat(64)];
  const candidate = await derive(password, salt);
  return timingSafeEqual(candidate, Buffer.from(key, "hex")) && valid;
}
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
// Managed auth is mandatory for a real deployment. Local credentials can only
// be used when no live catalogue, gateway or managed-auth configuration exists.
const providerUrl = (e: AuthSettings) =>
  (e.NEON_AUTH_BASE_URL || "").trim().replace(/\/$/, "");
const providerId = (e: AuthSettings) => digest(providerUrl(e));
const providerUserId = z.string().trim().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/);
export const managedConfigured = (e: AuthSettings) =>
  /^https:\/\/[a-z0-9.-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech\/[A-Za-z0-9_-]+\/auth$/.test(providerUrl(e));
export function authMode(e: AuthSettings): "managed" | "demo" | "disabled" {
  if (managedConfigured(e)) return "managed";
  if (
    e.AUTH_MODE === "managed" ||
    e.NEON_AUTH_BASE_URL ||
    e.DATABASE_URL ||
    e.RAZORPAY_KEY_ID ||
    e.RAZORPAY_KEY_SECRET ||
    e.OPEN_CHECKOUT === "true"
  )
    return "disabled";
  return "demo";
}
export const adminConfigured = (e: AuthSettings) =>
  emailSchema.safeParse(adminEmail(e)).success &&
  (authMode(e) === "managed"
    ? providerUserId.safeParse(e.ADMIN_USER_ID).success
    : authMode(e) === "demo" && hashFormat.test(e.ADMIN_PASSWORD_HASH || ""));
// An email alone is not a reserved admin identity: the first verified signup
// must be possible before the provider user ID exists.
const reservedAdmin = (e: AuthSettings, email: string, id?: string) =>
  !!e.ADMIN_USER_ID && (email === adminEmail(e) || id === e.ADMIN_USER_ID);
// Temporary opt-in, never inferred from unavailable email credentials.
export const skipSignupVerification = (e: AuthSettings) =>
  authMode(e) === "managed" && e.REQUIRE_EMAIL_VERIFICATION === "false";
// Existing session schema's admin_tag holds either a hashed administrator tag,
// NULL (verified customer), or this distinct unverified-customer marker.
const unverifiedCustomerTag = "unverified-customer-v1";
const managedUid = (e: AuthSettings, id: string) =>
  "neon:" + digest(providerUrl(e) + ":" + id);
const tag = (e: AuthSettings) =>
  digest(
    adminEmail(e) +
      "\0" +
      (authMode(e) === "managed"
        ? providerUrl(e) + ":" + e.ADMIN_USER_ID
        : e.ADMIN_PASSWORD_HASH),
  );
const adminId = (e: AuthSettings) =>
  authMode(e) === "managed" && e.ADMIN_USER_ID
    ? managedUid(e, e.ADMIN_USER_ID)
    : "admin:" + digest(adminEmail(e));
export const mailConfigured = (e: AuthSettings) =>
  !!(e.RESEND_API_KEY && e.MAIL_FROM);
const demo = (e: AuthSettings) => !e.DATABASE_URL && e.OPEN_CHECKOUT !== "true";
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
  const mode = authMode(e);
  if (mode === "disabled") return empty;
  if (mode === "managed") {
    return managedIdentity(e, session);
  }
  if (session.uid.startsWith("neon:")) return empty;
  if (session.admin_tag) {
    if (
      !adminConfigured(e) ||
      session.admin_tag !== tag(e) ||
      session.uid !== adminId(e)
    )
      return empty;
    return {
      uid: session.uid,
      email: adminEmail(e),
      phone: "",
      admin: true,
      emailVerified: true,
      phoneVerified: false,
    };
  }
  const c = await db
    .prepare(
      "SELECT uid,email,phone,email_verified,phone_verified FROM credentials WHERE uid=$1",
    )
    .bind(session.uid)
    .first<Credential>();
  if (!c || c.email === adminEmail(e)) return empty;
  return {
    uid: c.uid,
    email: c.email,
    phone: c.phone,
    admin: false,
    emailVerified: !!c.email_verified,
    phoneVerified: !!c.phone_verified,
  };
}
async function begin(r: Request, e: AuthSettings, uid: string, admin = false, emailVerified = true) {
  const db = e.DB!,
    token = random(),
    maxAge =
      authMode(e) === "managed"
        ? admin
          ? 3600 * 4
          : 3600 * 12
        : admin
          ? 3600 * 8
          : 3600 * 24 * 7;
  const old = tokenFrom(r);
  await db.batch([
    db
      .prepare("DELETE FROM auth_sessions WHERE expires<=$1 OR token=$2")
      .bind(now(), old ? digest(old) : ""),
    db
      .prepare(
        "INSERT INTO auth_sessions(token,uid,expires,admin_tag) VALUES($1,$2,$3,$4)",
      )
      .bind(digest(token), uid, now() + maxAge, admin ? tag(e) : emailVerified ? null : unverifiedCustomerTag),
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
async function sendMail(
  e: AuthSettings,
  to: string,
  subject: string,
  code: string,
) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + e.RESEND_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: e.MAIL_FROM,
      to: [to],
      subject,
      text:
        "Your Swathi code: " +
        code +
        "\n\nThis code expires in 30 minutes. Do not share it. If you did not request this, ignore this message.",
    }),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("mail");
}
async function issue(
  e: AuthSettings,
  uid: string,
  email: string,
  purpose: string,
) {
  const code = random(),
    id = purpose + ":" + uid;
  await e
    .DB!.prepare(
      "INSERT INTO auth_tokens(id,token,expires) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET token=excluded.token,expires=excluded.expires",
    )
    .bind(id, digest(code), now() + 1800)
    .run();
  await sendMail(
    e,
    email,
    purpose === "reset"
      ? "Reset your Swathi password"
      : "Verify your Swathi email",
    code,
  );
}
async function consume(db: ShopDatabase, id: string, token: string) {
  const result = await db
    .prepare("DELETE FROM auth_tokens WHERE id=$1 AND token=$2 AND expires>$3")
    .bind(id, digest(token), now())
    .run();
  return result.meta.changes === 1;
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
  who: Identity,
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
  if (authMode(e) === "managed") {
    try {
      return await managedAuth(action, body, r, e);
    } catch (cause) {
      if (cause instanceof z.ZodError || cause instanceof SyntaxError) throw cause;
      return error("Account service temporarily unavailable (" + authBackendReference(cause) + ").", 503);
    }
  }
  if (action === "register") {
    const input = z
      .object({
        name: z.string().trim().min(1).max(80),
        email: emailSchema,
        phone: phoneSchema,
        password: newPassword,
      })
      .parse(body);
    if (!(await throttle(db, r, "register", input.email, 5)))
      return error("Too many attempts. Try again in 15 minutes.", 429);
    const exists = await db
      .prepare("SELECT uid FROM credentials WHERE email=$1 OR phone=$2")
      .bind(input.email, input.phone)
      .first();
    if (input.email === adminEmail(e) || exists)
      return error(
        "Unable to create account. Sign in or use password recovery if you already have an account.",
        409,
      );
    const uid = crypto.randomUUID(),
      hash = await passwordHash(input.password);
    try {
      await db.batch([
        db
          .prepare(
            "INSERT INTO accounts(uid,email,name,created) VALUES($1,$2,$3,$4)",
          )
          .bind(uid, input.email, input.name, new Date().toISOString()),
        db
          .prepare(
            "INSERT INTO credentials(uid,email,phone,password) VALUES($1,$2,$3,$4)",
          )
          .bind(uid, input.email, input.phone, hash),
      ]);
    } catch {
      return error(
        "Unable to create account. Please sign in or try again.",
        409,
      );
    }
    return begin(r, e, uid);
  }
  if (action === "login") {
    const { identifier, password } = z
      .object({
        identifier: z.string().trim().min(1).max(254),
        password: z.string().min(1).max(128),
      })
      .parse(body);
    const mail = emailSchema.safeParse(identifier),
      mobile = phoneSchema.safeParse(identifier);
    const id = mail.success
      ? mail.data
      : mobile.success
        ? mobile.data
        : identifier.toLowerCase();
    if (!(await throttle(db, r, "login", id)))
      return error("Too many attempts. Try again in 15 minutes.", 429);
    if (mail.success && id === adminEmail(e) && adminConfigured(e)) {
      if (!(await passwordMatches(password, e.ADMIN_PASSWORD_HASH!)))
        return error("Invalid email/mobile or password.", 401);
      const uid = adminId(e);
      await db
        .prepare(
          "INSERT INTO accounts(uid,email,name,created) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        )
        .bind(uid, id, "Administrator", new Date().toISOString())
        .run();
      return begin(r, e, uid, true);
    }
    const c = await db
      .prepare("SELECT * FROM credentials WHERE email=$1 OR phone=$2")
      .bind(id, id)
      .first<Credential>();
    if (
      !(await passwordMatches(password, c?.password || "")) ||
      !c ||
      c.email === adminEmail(e)
    )
      return error("Invalid email/mobile or password.", 401);
    if (mobile.success && !c.phone_verified && !demo(e))
      return error(
        "Sign in using your email, then verify your mobile in My account.",
        403,
      );
    return begin(r, e, c.uid);
  }
  if (action === "forgot" || action === "reset") {
    const { email } = z.object({ email: emailSchema }).parse(body);
    if (!(await throttle(db, r, action, email, action === "forgot" ? 4 : 8)))
      return error("Too many attempts. Try again in 15 minutes.", 429);
    if (!mailConfigured(e))
      return error(
        "Email recovery is not configured. Contact store support.",
        503,
      );
    const c = await db
      .prepare("SELECT * FROM credentials WHERE email=$1")
      .bind(email)
      .first<Credential>();
    if (action === "forgot") {
      if (c && c.email_verified && email !== adminEmail(e)) {
        try {
          await issue(e, c.uid, email, "reset");
        } catch {
          console.warn("Password recovery email delivery failed");
        }
      }
      return reply({
        ok: true,
        message:
          "If a verified account matches, a reset code will arrive by email.",
      });
    }
    const { code, password } = z
      .object({
        code: z
          .string()
          .trim()
          .regex(/^[\w-]{43}$/),
        password: newPassword,
      })
      .parse(body);
    if (
      !c ||
      !c.email_verified ||
      email === adminEmail(e) ||
      !(await consume(db, "reset:" + c.uid, code))
    )
      return error("Invalid or expired reset code.");
    const hash = await passwordHash(password);
    await db.batch([
      db
        .prepare("UPDATE credentials SET password=$1 WHERE uid=$2")
        .bind(hash, c.uid),
      db.prepare("DELETE FROM auth_sessions WHERE uid=$1").bind(c.uid),
    ]);
    return reply({ ok: true }, 200, cookie(r, "", 0));
  }
  if (!who.uid || who.admin) return error("Sign in as a customer first.", 401);
  if (
    !(await throttle(db, r, action, who.uid, action.endsWith("send") ? 4 : 8))
  )
    return error("Too many attempts. Try again in 15 minutes.", 429);
  if (action === "email-send") {
    if (!mailConfigured(e))
      return error("Email verification is not configured.", 503);
    if (!who.emailVerified) await issue(e, who.uid, who.email, "email");
    return reply({ ok: true });
  }
  if (action === "email-confirm") {
    const { code } = z
      .object({
        code: z
          .string()
          .trim()
          .regex(/^[\w-]{43}$/),
      })
      .parse(body);
    if (!(await consume(db, "email:" + who.uid, code)))
      return error("Invalid or expired verification code.");
    await db
      .prepare("UPDATE credentials SET email_verified=1 WHERE uid=$1")
      .bind(who.uid)
      .run();
    return reply({ ok: true });
  }
  return error("Unknown action.", 404);
}

type ManagedUser = {
  uid: string;
  provider: string;
  provider_id: string;
  email: string;
  phone: string;
  phone_verified: number;
};
const externalUser = z.object({
  id: providerUserId,
  email: emailSchema,
  emailVerified: z.boolean(),
  name: z.string().optional(),
});
type ExternalUser = z.infer<typeof externalUser>;
async function managedIdentity(
  e: AuthSettings,
  session: { uid: string; admin_tag: string | null },
): Promise<Identity> {
  const c = await e
    .DB!.prepare("SELECT * FROM managed_users WHERE uid=$1 AND provider=$2")
    .bind(session.uid, providerId(e))
    .first<ManagedUser>();
  if (!c || c.uid !== managedUid(e, c.provider_id)) return empty;
  const isEligible =
    adminConfigured(e) &&
    c.provider_id === e.ADMIN_USER_ID &&
    c.email === adminEmail(e);
  if (session.admin_tag === unverifiedCustomerTag) {
    if (!skipSignupVerification(e) || reservedAdmin(e, c.email, c.provider_id)) return empty;
    return {uid:c.uid,email:c.email,phone:c.phone,admin:false,emailVerified:false,phoneVerified:!!c.phone_verified};
  }
  if (session.admin_tag) {
    if (!isEligible || session.admin_tag !== tag(e)) return empty;
    return {
      uid: c.uid,
      email: c.email,
      phone: c.phone,
      admin: true,
      emailVerified: true,
      phoneVerified: !!c.phone_verified,
    };
  }
  // Changing administrator configuration never elevates an existing customer session.
  if (
    isEligible ||
    reservedAdmin(e, c.email, c.provider_id)
  )
    return empty;
  return {
    uid: c.uid,
    email: c.email,
    phone: c.phone,
    admin: false,
    emailVerified: true,
    phoneVerified: !!c.phone_verified,
  };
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
  const isAdmin =
    user.emailVerified &&
    adminConfigured(e) &&
    user.id === e.ADMIN_USER_ID &&
    user.email === adminEmail(e);
  if (!user.emailVerified && !skipSignupVerification(e))
    return error("Verify your email before signing in.",403);
  if (!user.emailVerified && reservedAdmin(e, user.email, user.id))
    return error("Administrator email must be verified before signing in.",403);
  if (!isAdmin && reservedAdmin(e, user.email, user.id))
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
        isAdmin ? "Administrator" : name.success ? name.data : "Customer",
        new Date().toISOString(),
      ),
    db
      .prepare(
        "INSERT INTO managed_users(uid,provider,provider_id,email,phone) VALUES($1,$2,$3,$4,$5) ON CONFLICT(uid) DO UPDATE SET email=excluded.email",
      )
      .bind(
        uid,
        providerId(e),
        user.id,
        user.email,
        phone.success ? phone.data : "",
      ),
    db.prepare("UPDATE accounts SET email=$1 WHERE uid=$2").bind(user.email, uid),
  ]);
  return begin(r, e, uid, isAdmin, user.emailVerified);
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
    const temporary = skipSignupVerification(e);
    // The temporary mode accepts provider-created, real password accounts.
    // Never manufacture an authenticated session or mark an email as verified.
    if(!res.ok || !user || user.email!==input.email || (!temporary && (user.emailVerified || res.data.token))) {
      const reference = res.ok ? "AUTH-PROVIDER-RESPONSE" : "AUTH-PROVIDER-HTTP-" + res.status;
      console.warn("Swathi signup rejected", { reference });
      return error((temporary ? "Unable to create the account. Check Neon sign-up settings (" : "Unable to send the confirmation code. Check email verification configuration (") + reference + ").",res.status===429?429:400);
    }
    await authStep("CONTACT", () => db.prepare("INSERT INTO signup_contacts(provider,provider_id,phone) VALUES($1,$2,$3) ON CONFLICT DO NOTHING").bind(providerId(e),user.id,input.phone).run());
    if(temporary) {
      // Require a real Neon-issued token before minting a shop session.
      if(typeof res.data.token === "string" && res.data.token) return authStep("PROFILE", () => managedBegin(r,e,user));
      return reply({ok:true,signInRequired:true,message:"Account created. Sign in with your email and password. If Neon still requires a code, ask the store to turn off Verify at Sign-up."});
    }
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
    if(!user || user.email!==email.data || typeof res.data.token!=="string" || !res.data.token || (!user.emailVerified && !skipSignupVerification(e))) return error("Invalid email or password, or email not verified.",401);
    return authStep("PROFILE", () => managedBegin(r,e,user));
  }
  if(["confirm","resend","forgot","reset"].includes(action)){
    const {email}=z.object({email:emailSchema}).parse(body);
    if(!(await authStep("RATE", () => throttle(db,r,action,email,action==="forgot"||action==="resend"?4:8)))) return error("Too many attempts. Try again in 15 minutes.",429);
    if(action==="resend"||action==="forgot"){
      if(!reservedAdmin(e,email)){
        const res=await provider(e,r,action==="resend"?"email-otp/send-verification-otp":"email-otp/request-password-reset",action==="resend"?{email,type:"email-verification"}:{email});
        if(!res.ok && (res.status>=500||res.status===429)) return error("Email service temporarily unavailable.",503);
      }
      return reply({ok:true,message:"If the account is eligible, a code will arrive by email."});
    }
    if(reservedAdmin(e,email)) return error("Administrator recovery is managed separately.",403);
    const {code}=z.object({code:codeSchema}).parse(body);
    if(action==="confirm"){
      const res=await provider(e,r,"email-otp/verify-email",{email,otp:code});
      if(!res.ok || res.data.status===false) return error("Invalid or expired email code.");
      const user=authenticatedUser(res);
      if(user && user.emailVerified && user.email===email && user.id!==e.ADMIN_USER_ID && typeof res.data.token==="string" && res.data.token) return authStep("PROFILE", () => managedBegin(r,e,user));
      // Better Auth may verify without creating a session. Never mint one from an email claim alone.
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
