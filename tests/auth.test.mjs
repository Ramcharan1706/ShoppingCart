import test from "node:test";
import assert from "node:assert/strict";
import {
  database,
  session,
  call,
  configureAdmin,
  password,
  administrator,
} from "./harness.mjs";
test("native registration, email and phone login, cookies, logout and admin isolation", async () => {
  const e = { DB: database() };
  await configureAdmin(e);
  const guest = session(e, "forged", e.ADMIN_EMAIL);
  assert.equal((await call(guest, "admin/orders", {})).status, 403);
  const info = {
    name: "Test user",
    email: "CUSTOMER@example.com",
    phone: "9876543210",
    password,
  };
  const c = session(e);
  const register = await call(c, "auth/register", {
    ...info,
    admin: true,
    email: e.ADMIN_EMAIL,
  });
  assert.equal(register.status, 409);
  const signup = await call(c, "auth/register", { ...info, admin: true });
  assert.equal(signup.status, 200);
  const cookie = signup.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.equal(
    (await (await call(c, "store")).json()).config.email,
    "customer@example.com",
  );
  assert.equal((await call(c, "admin/orders", {})).status, 403);
  const duplicate = await call(guest, "auth/register", info);
  assert.equal(duplicate.status, 409);
  assert.equal(
    (
      await call(guest, "auth/login", {
        identifier: info.email,
        password: "wrong password",
      })
    ).status,
    401,
  );
  const stored = await e.DB.prepare(
    "SELECT password FROM credentials WHERE email=$1",
  )
    .bind("customer@example.com")
    .first();
  assert.match(stored.password, /^pbkdf2-sha256\$600000\$/);
  assert.ok(!stored.password.includes(password));
  for (const identifier of [info.email, "+91 9876543210"]) {
    const response = await call(c, "auth/login", { identifier, password });
    assert.equal(response.status, 200);
  }
  const replay = (
    await call(c, "auth/login", { identifier: info.email, password })
  ).headers
    .get("set-cookie")
    .split(";")[0];
  await call(c, "auth/logout", {});
  assert.equal((await call(c, "orders", {})).status, 401);
  assert.equal(
    (
      await guest("/api/orders", {
        method: "POST",
        body: "{}",
        headers: { cookie: replay },
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await c("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ identifier: info.email, password }),
        headers: { origin: "https://evil.test" },
      })
    ).status,
    403,
  );
  const a = await administrator(e);
  assert.equal((await (await call(a, "store")).json()).config.admin, true);
  await configureAdmin(e, "new-owner@example.com");
  assert.equal((await call(a, "admin/orders", {})).status, 403);
});
test("Email verification and password reset are single-purpose and revoke sessions", async (t) => {
  const e = {
    DB: database(),
    RESEND_API_KEY: "fake",
    MAIL_FROM: "shop@example.com",
  };
  let code = "";
  const previous = globalThis.fetch;
  t.after(() => (globalThis.fetch = previous));
  globalThis.fetch = async (url, options) => {
    if (String(url).includes("resend.com")) {
      code = JSON.parse(options.body).text.match(/code: ([\w-]+)/)[1];
      return Response.json({ id: "mock" });
    }
    throw Error("unexpected request");
  };
  const c = session(e),
    other = session(e);
  const data = {
    name: "Test",
    email: "verify@example.com",
    phone: "9123456789",
    password,
  };
  assert.equal((await call(c, "auth/register", data)).status, 200);
  assert.equal((await call(c, "auth/email-send", {})).status, 200);
  const emailCode = code;
  assert.equal(
    (await call(c, "auth/email-confirm", { code: emailCode })).status,
    200,
  );
  assert.equal(
    (await call(c, "auth/email-confirm", { code: emailCode })).status,
    400,
  );
  const config = (await (await call(c, "store")).json()).config;
  assert.equal(config.emailVerified, true);
  assert.equal(config.phoneVerified, false);
  assert.equal(
    (await call(other, "auth/login", { identifier: data.phone, password }))
      .status,
    200,
  );
  assert.equal(
    (await call(other, "auth/forgot", { email: data.email })).status,
    200,
  );
  const newPassword = "My new safe password 2026!";
  assert.equal(
    (
      await call(other, "auth/reset", {
        email: data.email,
        code: emailCode,
        password: newPassword,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(other, "auth/reset", {
        email: data.email,
        code,
        password: newPassword,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(other, "auth/reset", {
        email: data.email,
        code,
        password: newPassword,
      })
    ).status,
    400,
  );
  assert.equal((await call(c, "orders", {})).status, 401);
  assert.equal(
    (await call(c, "auth/login", { identifier: data.email, password })).status,
    401,
  );
  assert.equal(
    (
      await call(c, "auth/login", {
        identifier: data.phone,
        password: newPassword,
      })
    ).status,
    200,
  );
});
test("Repeated password attempts are rate limited", async () => {
  const c = session({ DB: database() });
  for (let i = 0; i < 8; i++)
    assert.equal(
      (
        await call(c, "auth/login", {
          identifier: "unknown@example.com",
          password: "wrong",
        })
      ).status,
      401,
    );
  assert.equal(
    (
      await call(c, "auth/login", {
        identifier: "unknown@example.com",
        password: "wrong",
      })
    ).status,
    429,
  );
});
