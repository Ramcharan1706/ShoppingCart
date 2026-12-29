import test from "node:test";
import assert from "node:assert/strict";
import { imageStorage } from "../server/neon-storage.ts";
import { createHash } from "node:crypto";
test("Neon storage signs bucket-scoped PUT/GET; private credentials are not in URLs",async t=>{
 const e={AWS_ENDPOINT_URL_S3:"https://storage.example.neon.tech/branch",AWS_REGION:"ap-southeast-1",AWS_ACCESS_KEY_ID:"test-key",AWS_SECRET_ACCESS_KEY:"test-secret",NEON_STORAGE_BUCKET:"swathi-images"};
 const store=imageStorage(e), key=crypto.randomUUID()+".webp";
 const image=new Uint8Array([1,2,3]), calls=[];
 const old=globalThis.fetch;t.after(()=>globalThis.fetch=old);
 globalThis.fetch=async(request)=>{
  const url=request.url,opts={method:request.method,headers:Object.fromEntries(request.headers)};
  calls.push({url:String(url),opts});
  assert.equal(String(url),"https://storage.example.neon.tech/branch/swathi-images/"+key);
  assert.match(opts.headers.authorization,/^AWS4-HMAC-SHA256 Credential=test-key\/\d{8}\/ap-southeast-1\/s3\/aws4_request, SignedHeaders=.*Signature=[a-f0-9]{64}$/);
  assert.ok(!String(url).includes("test-secret"));
  if(opts.method==="PUT"){assert.equal(opts.headers["x-amz-content-sha256"],createHash("sha256").update(image).digest("hex"));assert.equal(opts.headers["content-type"],"image/webp");return new Response(null,{status:200});}
  return new Response(image,{status:200});
 };
 await store.put(key,image,"image/webp");
 const got=await store.get(key);assert.equal(got.contentType,"image/webp");assert.deepEqual(new Uint8Array(await new Response(got.body).arrayBuffer()),image);
 assert.equal(calls.length,2);
 await assert.rejects(store.get("../secret"));
 assert.throws(()=>imageStorage({...e,AWS_ENDPOINT_URL_S3:"https://example.com/"}));
});
