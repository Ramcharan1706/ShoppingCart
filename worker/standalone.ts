import { shop } from "../server/shop";
type Env = Parameters<typeof shop>[1] & { ASSETS: Fetcher };
export default {
  async fetch(request: Request, env: Env, ctx:ExecutionContext) {
    const url=new URL(request.url);
    if(url.pathname.startsWith("/api/")){
      if(request.method==="GET" && /^\/api\/images\/[a-f0-9-]{36}\.(jpeg|png|webp)$/.test(url.pathname)){
        // Public immutable product images, not personal data. No cookie or query in the cache key.
        const key=new Request(url.origin+url.pathname,{method:"GET"});
        const cache=await caches.open("swathi-images-v1");
        const cached=await cache.match(key);
        if(cached)return cached;
        const response=await shop(key,env);
        if(response.ok)ctx.waitUntil(cache.put(key,response.clone()).catch(()=>{}));
        return response;
      }
      return shop(request,env);
    }
    return env.ASSETS.fetch(request);
  },
};
