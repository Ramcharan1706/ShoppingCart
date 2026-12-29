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
