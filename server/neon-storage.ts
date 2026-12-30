import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";
export type StorageSettings = {
  AWS_ENDPOINT_URL_S3?: string;
  AWS_REGION?: string;
  AWS_ACCESS_KEY_ID?: string;
  AWS_SECRET_ACCESS_KEY?: string;
  NEON_STORAGE_BUCKET?: string;
};
export type ImageStorage = {
  check():Promise<boolean>;
  put(key:string, bytes:Uint8Array, contentType:string):Promise<void>;
  get(key:string):Promise<{body:BodyInit|null;contentType:string}|null>;
};
const sha = (value:string|Uint8Array) => createHash("sha256").update(value).digest("hex");
const validKey = (key:string) => /^[a-f0-9-]{36}\.(jpeg|png|webp)$/.test(key);
export function storageConfigured(e:StorageSettings) {
  try {
    const u=new URL(e.AWS_ENDPOINT_URL_S3 || "");
    return !!(u.protocol==="https:" && u.hostname.endsWith(".neon.tech") && !u.username && !u.password && !u.search && !u.hash &&
      /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(e.NEON_STORAGE_BUCKET || "") && /^[a-z0-9-]+$/.test(e.AWS_REGION || "") && e.AWS_ACCESS_KEY_ID && e.AWS_SECRET_ACCESS_KEY);
  } catch { return false; }
}
export function imageStorage(e:StorageSettings):ImageStorage|undefined {
  const {AWS_ENDPOINT_URL_S3:endpoint,AWS_REGION:region,AWS_ACCESS_KEY_ID:access,AWS_SECRET_ACCESS_KEY:secret,NEON_STORAGE_BUCKET:bucket}=e;
  if (!endpoint || !region || !access || !secret || !bucket) return;
  const base = new URL(endpoint);
  if (base.protocol!=="https:" || !base.hostname.endsWith(".neon.tech") || base.username || base.password || base.search || base.hash || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || !/^[a-z0-9-]+$/.test(region)) throw Error("Invalid Neon object storage configuration");
  const client = new AwsClient({accessKeyId:access,secretAccessKey:secret,region,service:"s3",retries:0});
  async function send(method:"GET"|"PUT",key:string,bytes?:Uint8Array,contentType?:string) {
    if (!validKey(key)) throw Error("Invalid image key");
    const url=new URL(base.href);
    url.pathname=base.pathname.replace(/\/$/,"")+"/"+encodeURIComponent(bucket!)+"/"+encodeURIComponent(key);
    const headers:Record<string,string>={"x-amz-content-sha256":sha(bytes??"")};
    if(contentType) headers["content-type"]=contentType;
    // Sign private path-style requests using the small AWS SigV4 client.
    return client.fetch(url,{method,headers,body:bytes as BodyInit|undefined,redirect:"manual",signal:AbortSignal.timeout(15000)});
  }
  return {
    async check() {
      const url=new URL(base.href);
      url.pathname=base.pathname.replace(/\/$/,"")+"/"+encodeURIComponent(bucket);
      const r=await client.fetch(url,{method:"HEAD",headers:{"x-amz-content-sha256":sha("")},redirect:"manual",signal:AbortSignal.timeout(8000)});
      return r.ok;
    },
    async put(key,bytes,contentType){const r=await send("PUT",key,bytes,contentType);if(!r.ok)throw Error("Neon image upload failed");},
    async get(key){const r=await send("GET",key);if(r.status===404)return null;if(!r.ok)throw Error("Neon image retrieval failed");return {body:r.body,contentType:"image/"+key.split(".").at(-1)};}
  };
}
