// Smoke-test the deployable Worker, not just the Node shop handler.
// Every outbound request is intercepted; no real DB credentials, emails, or payments.
import assert from "node:assert/strict";
import { Miniflare, Response as WorkerResponse } from "miniflare";
import { localDatabase } from "../server/local-db.ts";
import { mockNeonAuth, otp } from "./mock-neon-auth.mjs";
const password = "Runtime test-only password! 2026";

const instance = localDatabase();
const fake = { DATABASE_URL: "postgresql://test:fake@ep-test.us-east-2.aws.neon.tech/neondb?sslmode=require" };
const provider = mockNeonAuth(fake, {password});
const noOtp = process.argv.includes("--no-otp");
if(noOtp) {
  // Include otherwise valid payment settings to prove the temporary mode still closes checkout.
  Object.assign(fake,{REQUIRE_EMAIL_VERIFICATION:"false",OPEN_CHECKOUT:"true",RAZORPAY_KEY_ID:"rzp_test_mock",RAZORPAY_KEY_SECRET:"fake",RAZORPAY_WEBHOOK_SECRET:"fake",RESEND_API_KEY:"fake",MAIL_FROM:"store@example.com",SUPPORT_EMAIL:"support@example.com",SELLER_DETAILS:"Test",RETURN_POLICY:"Test",SHIPPING_POLICY:"Test",PRIVACY_POLICY:"Test"});
  provider.disableConfirmations();
}
Object.assign(fake, { AWS_ENDPOINT_URL_S3:"https://storage.example.neon.tech/branch", AWS_REGION:"ap-southeast-1", AWS_ACCESS_KEY_ID:"test-key", AWS_SECRET_ACCESS_KEY:"test-secret", NEON_STORAGE_BUCKET:"swathi-images" });
const objects = new Map();
let redirectAuth = false, redirectStorage = false;
let providerCalls = 0, dbCalls = 0, storageCalls = 0;
const json = (data, status = 200) => new WorkerResponse(JSON.stringify(data), {status, headers:{"content-type":"application/json"}});
const query = async (pg, {query: sql, params}) => {
  const result = await pg.query(sql, params, {rowMode:"array"});
  return { ...result, rowCount: result.affectedRows || result.rowCount || result.rows.length,
    rows: result.rows.map(row => row.map(v => v === null ? null : typeof v === "object" ? JSON.stringify(v) : String(v))) };
};
const mf = new Miniflare({
  modules: true,
  scriptPath: process.argv[2] || "dist/worker-check/standalone.js",
  compatibilityDate: "2026-05-15",
  compatibilityFlags: ["nodejs_compat"],
  bindings: fake,
  outboundService: async (req) => {
    const url = new URL(req.url);
    if (url.href.startsWith(fake.NEON_AUTH_BASE_URL + "/")) {
      providerCalls++;
      if(noOtp) assert.ok(!url.pathname.includes("/email-otp/"),"Temporary signup must not call OTP endpoints");
      if (redirectAuth) return new WorkerResponse(null,{status:307, headers:{location:"https://never-follow.example.invalid/"}});
      const response = await provider.fetch(url.href, {headers:Object.fromEntries(req.headers),body:await req.text()});
      return new WorkerResponse(await response.text(), {status:response.status,headers:response.headers});
    }
    if (url.hostname === "storage.example.neon.tech") {
      storageCalls++;
      assert.match(req.headers.get("authorization"), /^AWS4-HMAC-SHA256 Credential=test-key\//);
      assert.match(url.pathname, /^\/branch\/swathi-images\/[a-f0-9-]{36}\.png$/);
      if (redirectStorage) return new WorkerResponse(null,{status:307,headers:{location:"https://never-follow.example.invalid/"}});
      if(req.method === "PUT") { objects.set(url.pathname, new Uint8Array(await req.arrayBuffer())); return new WorkerResponse(null,{status:200}); }
      if(req.method === "GET") return objects.has(url.pathname) ? new WorkerResponse(objects.get(url.pathname),{status:200}) : new WorkerResponse(null,{status:404});
      throw Error("unexpected storage request");
    }
    assert.equal(url.hostname, "api.us-east-2.aws.neon.tech", "unexpected outbound request");
    dbCalls++;
    assert.ok(req.headers.get("neon-connection-string")?.includes("ep-test"));
    try {
      await instance.ready;
      const body = await req.json();
      if (body.queries) return json({results:await instance.pg.transaction(async tx => {
        const all = []; for (const q of body.queries) all.push(await query(tx,q)); return all;
      })});
      return json(await query(instance.pg, body));
    } catch (e) {
      console.error("Test SQL fixture error", e.code, e.message);
      return json({code:e.code||"XX000",message:"Test SQL fixture failed"},400);
    }
  },
});
const origin = "https://swathi.test";
let cookie = "";
async function call(path, data) {
  const response = await mf.dispatchFetch(origin + "/api/" + path, {
    ...(data === undefined ? {} : {method:"POST",body:JSON.stringify(data)}),
    headers: {origin,"content-type":"application/json",...(cookie ? {cookie} : {})},
  });
  const body = await response.json();
  if (response.headers.get("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
  return {status: response.status, body, headers: response.headers};
}
try {
  const config = await call("store");
  assert.equal(config.status,200,JSON.stringify(config.body));
  assert.equal(config.body.config.authMode,"managed");
  const user = {name:"Test",email:"worker-test@example.com",phone:"9876543210",password};
  let res = await call("auth/register",user);
  assert.equal(res.status,200,JSON.stringify(res.body));
  assert.equal(config.body.config.signupVerificationRequired,!noOtp);
  if(noOtp) {
    assert.equal(res.body.verificationRequired,undefined);
    assert.match(res.headers.get("set-cookie"),/HttpOnly/);
    assert.equal(config.body.config.ready,false);
  } else {
    assert.equal(res.body.verificationRequired,true);
    res = await call("auth/confirm",{email:user.email,code:otp});
    assert.equal(res.status,200,JSON.stringify(res.body));
  }
  res = await call("auth/login",{identifier:user.email,password});
  assert.equal(res.status,200,JSON.stringify(res.body)); assert.match(res.headers.get("set-cookie"),/HttpOnly/);
  res = await call("store");
  assert.equal(res.status,200,JSON.stringify(res.body)); assert.equal(res.body.config.emailVerified,!noOtp);
  res = await call("admin/orders",{}); assert.equal(res.status,403);
  res = await call("auth/logout",{}); assert.equal(res.status,200);
  res = await call("store"); assert.equal(res.body.profile,null);
  redirectAuth = true;
  const before = providerCalls;
  res = await call("auth/login",{identifier:user.email,password});
  assert.equal(res.status,503); assert.match(res.body.error,/AUTH-PROVIDER-REDIRECT/);
  assert.equal(providerCalls,before+1);
  redirectAuth = false;
  res = await call("auth/login",{identifier:fake.ADMIN_EMAIL,password});
  assert.equal(res.status,200,JSON.stringify(res.body));
  res = await call("store"); assert.equal(res.body.config.admin,true);
  const png = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,0,0,0,0,0]);
  const upload = () => mf.dispatchFetch(origin+"/api/admin/upload",{method:"POST",body:png,headers:{origin,cookie,"content-type":"image/png"}});
  const uploaded = await upload();
  assert.equal(uploaded.status,200,await uploaded.clone().text());
  const {path} = await uploaded.json();
  const downloaded = await mf.dispatchFetch(origin+path);
  assert.equal(downloaded.status,200);
  assert.equal(downloaded.headers.get("content-type"),"image/png");
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()),png);
  const beforeStorage = storageCalls;
  redirectStorage = true;
  const blocked = await upload();
  assert.equal(blocked.status,503); assert.equal(storageCalls,beforeStorage+1);
  assert.ok(providerCalls >= (noOtp ? 4 : 5)); assert.ok(dbCalls > 5); assert.ok(storageCalls >= 3);
  console.log("Worker runtime smoke test passed ("+(noOtp?"temporary no-OTP":"required OTP")+"): storefront, registration, login, authorization, logout, signed image upload and retrieval, redirect rejection. Intercepted DB/auth/storage requests:",dbCalls,providerCalls,storageCalls);
} finally {
  await mf.dispose(); await instance.ready; await instance.pg.close();
}
