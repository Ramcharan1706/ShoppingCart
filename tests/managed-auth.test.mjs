import test from "node:test";
import assert from "node:assert/strict";
import {
  database,
  session,
  call,
  password,
  administrator,
  customer,
} from "./harness.mjs";
import { mockNeonAuth, otp, recoveryOtp } from "./mock-neon-auth.mjs";
test("Managed authentication confirms email, never writes local password hashes, revokes recovery sessions", async (t) => {
  const e = { DB: database() },
    mock = mockNeonAuth(e);
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  globalThis.fetch = mock.fetch;
  const buyer = session(e),
    another = session(e),
    guest = session(e, "spoof", e.ADMIN_EMAIL);
  const data = {
    email: "buyer@example.com",
    phone: "9876543210",
    name: "Buyer",
    password,
    admin: true,
  };
  const register = await call(buyer, "auth/register", data);
  assert.equal(register.status, 200);
  assert.equal((await register.json()).verificationRequired, true);
  assert.equal(register.headers.get("set-cookie"), null);
  assert.equal((await call(buyer, "orders", {})).status, 401);
  assert.equal(
    (await call(buyer, "auth/login", { identifier: data.email, password }))
      .status,
    401,
  );
  assert.equal(
    (await call(buyer, "auth/confirm", { email: data.email, code: "000000" }))
      .status,
    400,
  );
  const confirmation = await call(buyer, "auth/confirm", {
    email: data.email,
    code: otp,
  });
  assert.equal(confirmation.status, 200);
  assert.equal((await confirmation.json()).signInRequired,true);
  const login=await call(buyer,"auth/login",{identifier:data.email,password});
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  assert.equal(
    (await call(buyer, "auth/confirm", { email: data.email, code: otp }))
      .status,
    400,
  );
  const settings = (await (await call(buyer, "store")).json()).config;
  assert.equal(settings.authMode, "managed");
  assert.equal(settings.emailVerified, true);
  assert.equal(settings.mobileLogin, false);
  assert.equal((await call(buyer, "admin/orders", {})).status, 403);
  assert.equal((await call(guest, "admin/orders", {})).status, 403);
  assert.equal(
    (await e.DB.prepare("SELECT count(*) AS n FROM credentials").first()).n,
    0,
  );
  assert.equal(
    (await call(another, "auth/login", { identifier: data.phone, password }))
      .status,
    401,
  );
  assert.equal(
    (await call(another, "auth/login", { identifier: data.email, password }))
      .status,
    200,
  );
  assert.equal((await call(another, "auth/phone-send", {})).status, 404);
  assert.equal(
    (await call(another, "auth/forgot", { email: data.email })).status,
    200,
  );
  const next = "A changed password! 2026";
  assert.equal(
    (
      await call(another, "auth/reset", {
        email: data.email,
        code: otp,
        password: next,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(another, "auth/reset", {
        email: data.email,
        code: recoveryOtp,
        password: next,
      })
    ).status,
    200,
  );
  assert.equal((await call(buyer, "orders", {})).status, 401);
  assert.equal(
    (await call(buyer, "auth/login", { identifier: data.email, password }))
      .status,
    401,
  );
  assert.equal(
    (
      await call(buyer, "auth/login", {
        identifier: data.email,
        password: next,
      })
    ).status,
    200,
  );
  const staff = await administrator(e);
  assert.equal((await call(staff, "admin/orders", {})).status, 200);
  e.ADMIN_USER_ID = crypto.randomUUID();
  assert.equal((await call(staff, "admin/orders", {})).status, 403);
  assert.equal(
    (await call(guest, "auth/login", { identifier: e.ADMIN_EMAIL, password }))
      .status,
    403,
  );
});
test("Managed accounts may share contact numbers; phones never grant sign-in", async (t) => {
 const e={DB:database()},mock=mockNeonAuth(e),previous=globalThis.fetch;
 t.after(()=>globalThis.fetch=previous);globalThis.fetch=mock.fetch;
 for(const email of ["a@example.com","b@example.com"]){
   const c=session(e);
   assert.equal((await call(c,"auth/register",{name:"Test",email,phone:"9888888888",password})).status,200);
   assert.equal((await call(c,"auth/confirm",{email,code:otp})).status,200);
   assert.equal((await call(c,"auth/login",{identifier:email,password})).status,200);
   assert.equal((await call(c,"auth/login",{identifier:"9888888888",password})).status,401);
 }
});
test("Managed signup and reset accept 8-character passwords and reject shorter ones", async (t) => {
  const e = { DB: database() };
  const mock = mockNeonAuth(e);
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  globalThis.fetch = mock.fetch;
  const buyer = session(e);
  const data = { name: "Test", email: "eight@example.com", phone: "9876543210", password: "xQ!2wE7#" };
  assert.equal((await call(buyer, "auth/register", { ...data, password: "xQ!2wE7" })).status, 400);
  assert.equal((await call(buyer, "auth/register", data)).status, 200);
  assert.equal((await call(buyer, "auth/confirm", { email: data.email, code: otp })).status, 200);
  assert.equal((await call(buyer, "auth/login", { identifier: data.email, password: data.password })).status, 200);
  assert.equal((await call(buyer, "auth/forgot", { email: data.email })).status, 200);
  assert.equal((await call(buyer, "auth/reset", { email: data.email, code: recoveryOtp, password: "aZ!9mP3" })).status, 400);
  assert.equal((await call(buyer, "auth/reset", { email: data.email, code: recoveryOtp, password: "aZ!9mP3#" })).status, 200);
  assert.equal((await call(buyer, "auth/login", { identifier: data.email, password: "aZ!9mP3#" })).status, 200);
});

test("Auth failures expose safe diagnostic stages without secrets", async (t) => {
  const e = { DB: database() };
  mockNeonAuth(e);
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const originalWarn = console.warn;
  const originalPrepare = e.DB.prepare;
  const logs = [];
  const secret = "DO-NOT-LOG-TEST-CREDENTIAL";
  t.after(() => {
    globalThis.fetch = originalFetch;
    console.error = originalError;
    console.warn = originalWarn;
    e.DB.prepare = originalPrepare;
  });
  console.error = (...args) => logs.push(JSON.stringify(args));
  console.warn = (...args) => logs.push(JSON.stringify(args));
  const client = session(e);
  const data = { name: "Test", email: "error@example.com", phone: "9876543210", password };
  e.DB.prepare = (query) => {
    if (query.startsWith("INSERT INTO auth_rate")) throw Object.assign(new Error(secret), { code: "42501" });
    return originalPrepare(query);
  };
  let res = await call(client, "auth/register", data);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /AUTH-RATE-42501/);
  e.DB.prepare = originalPrepare;
  globalThis.fetch = async () => { throw new Error(secret); };
  res = await call(client, "auth/register", data);
  assert.equal(res.status, 503);
  assert.match((await res.json()).error, /AUTH-PROVIDER/);
  globalThis.fetch = async () => Response.json({ error: secret }, { status: 403 });
  res = await call(client, "auth/register", data);
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /AUTH-PROVIDER-HTTP-403/);
  assert.ok(logs.some(line => line.includes("AUTH-RATE-42501")));
  assert.ok(logs.some(line => line.includes("AUTH-PROVIDER")));
  assert.ok(logs.every(line => !line.includes(secret) && !line.includes(data.email) && !line.includes(password)));
});

test("Managed mode cannot fall back to local passwords and unsafe provider configuration is rejected", async (t) => {
  const e = { DB: database(), AUTH_MODE: "managed" },
    g = session(e);
  assert.equal(
    (
      await call(g, "auth/register", {
        name: "X",
        email: "x@example.com",
        phone: "9876543210",
        password,
      })
    ).status,
    503,
  );
  assert.equal(
    (await (await call(g, "store")).json()).config.authMode,
    "disabled",
  );
  const old = { DB: database() };
  const c = await customer(old, "old@example.com");
  assert.equal((await call(c, "orders", {})).status, 200);
  const mock = mockNeonAuth(old);
  mock.disableConfirmations();
  const original = globalThis.fetch;
  t.after(() => (globalThis.fetch = original));
  globalThis.fetch = mock.fetch;
  assert.equal((await call(c, "orders", {})).status, 401);
  assert.equal(
    (
      await call(c, "auth/register", {
        name: "X",
        email: "x@example.com",
        phone: "9876543210",
        password,
      })
    ).status,
    400,
  );
  old.NEON_AUTH_BASE_URL = "https://evil.example/auth";
  assert.equal(
    (await (await call(c, "store")).json()).config.authMode,
    "disabled",
  );
});

test("Administrator email can bootstrap before provider ID exists; customer sessions never become admin", async (t) => {
  const env = { DB: database() };
  const mock = mockNeonAuth(env, {adminEmail: "existing@example.com"});
  env.ADMIN_EMAIL = "new-owner@example.com";
  delete env.ADMIN_USER_ID;
  const before = globalThis.fetch;
  t.after(() => globalThis.fetch = before);
  globalThis.fetch = mock.fetch;
  const client = session(env);
  const data = {name:"Owner",email:env.ADMIN_EMAIL,phone:"9876543210",password};
  assert.equal((await call(client,"auth/register",data)).status,200);
  assert.equal((await call(client,"auth/confirm",{email:data.email,code:otp})).status,200);
  assert.equal((await call(client,"auth/login",{identifier:data.email,password})).status,200);
  assert.equal((await call(client,"admin/orders",{})).status,403);
  env.ADMIN_USER_ID = mock.users.get(data.email).id;
  assert.equal((await call(client,"admin/orders",{})).status,403);
  assert.equal((await call(client,"auth/login",{identifier:data.email,password})).status,200);
  assert.equal((await call(client,"admin/orders",{})).status,200);
});
test("Neon trusted-origin misconfiguration is not misreported as bad credentials", async (t) => {
  const env = { DB: database() };
  mockNeonAuth(env);
  const before = globalThis.fetch;
  t.after(() => globalThis.fetch = before);
  globalThis.fetch = async (_url, opts) => {
    assert.equal(opts.redirect, "manual");
    return Response.json({code:"INVALID_ORIGIN",message:"upstream private details"}, {status:403});
  };
  const res = await call(session(env),"auth/login",{identifier:"buyer@example.com",password});
  assert.equal(res.status,503);
  const body = await res.json();
  assert.match(body.error,/AUTH-ORIGIN/);
  assert.doesNotMatch(body.error,/upstream private details/);
});

test("Temporary no-OTP registration and login keep emails unverified; strict mode revokes unverified sessions", async (t) => {
  const env = { DB: database(), REQUIRE_EMAIL_VERIFICATION:"false" };
  const mock = mockNeonAuth(env);
  mock.disableConfirmations();
  const original = globalThis.fetch;
  const paths = [];
  t.after(() => globalThis.fetch = original);
  globalThis.fetch = async (url, opts) => {
    paths.push(String(url).split("/auth/").at(-1));
    return mock.fetch(url,opts);
  };
  const buyer=session(env);
  const data={name:"Temporary Customer",email:"skip-otp@example.com",phone:"9876543210",password};
  const register=await call(buyer,"auth/register",data);
  assert.equal(register.status,200);
  assert.match(register.headers.get("set-cookie"), /HttpOnly/);
  assert.equal((await register.json()).verificationRequired,undefined);
  let store=await (await call(buyer,"store")).json();
  assert.equal(store.profile.name,"Temporary Customer");
  assert.equal(store.config.emailVerified,false);
  assert.equal(store.config.signupVerificationRequired,false);
  assert.equal(store.config.ready,false);
  assert.equal((await call(buyer,"admin/orders",{})).status,403);
  assert.equal(paths.some(p=>p.includes("email-otp")),false);
  assert.equal((await call(buyer,"auth/logout",{})).status,200);
  assert.equal((await call(buyer,"auth/login",{identifier:data.email,password:"incorrect"})).status,401);
  assert.equal((await call(buyer,"auth/login",{identifier:data.email,password})).status,200);
  // Simulate the newly pinned admin ID of an unverified person. No privilege.
  env.ADMIN_EMAIL=data.email; env.ADMIN_USER_ID=mock.users.get(data.email).id;
  assert.equal((await call(buyer,"admin/orders",{})).status,403);
  assert.equal((await call(buyer,"auth/login",{identifier:data.email,password})).status,403);
  env.ADMIN_EMAIL=mock.admin.email; env.ADMIN_USER_ID=mock.admin.id;
  // Legitimately verified administrator can still sign in.
  const staff=await administrator(env);
  assert.equal((await call(staff,"admin/orders",{})).status,200);
  // User created before temporary mode can also log in after Neon changes.
  const earlier={id:crypto.randomUUID(),email:"earlier@example.com",emailVerified:false,name:"Previous account",password};
  mock.users.set(earlier.email,earlier);
  const previous=session(env);
  assert.equal((await call(previous,"auth/login",{identifier:earlier.email,password})).status,200);
  assert.equal((await (await call(previous,"store")).json()).config.emailVerified,false);
  // A runtime flag change must take effect for existing sessions immediately.
  env.REQUIRE_EMAIL_VERIFICATION="true";
  assert.equal((await (await call(buyer,"store")).json()).profile,null);
  assert.equal((await (await call(previous,"store")).json()).profile,null);
  assert.equal((await call(previous,"auth/login",{identifier:earlier.email,password})).status,401);
  mock.enableConfirmations();
  assert.equal((await call(previous,"auth/resend",{email:earlier.email})).status,200);
  assert.equal((await call(previous,"auth/confirm",{email:earlier.email,code:otp})).status,200);
  assert.equal((await call(previous,"auth/login",{identifier:earlier.email,password})).status,200);
  store=await (await call(previous,"store")).json();
  assert.equal(store.config.emailVerified,true);
  assert.equal(store.config.signupVerificationRequired,true);
});
