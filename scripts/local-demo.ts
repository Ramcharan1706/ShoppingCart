// Credential-free local preview, not a deployed service. Uses embedded Postgres
// and a temporary image folder. No providers are contacted and no payments occur.
import {createServer} from "node:http";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import {localDatabase} from "../server/local-db";
import {shop} from "../server/shop";
const root=resolve("dist/standalone/public"), storage=resolve(".local-demo/images");
await mkdir(storage,{recursive:true});
const local=localDatabase(".local-demo/postgres");
await local.ready;
const settings:Parameters<typeof shop>[1]={
 DB:local.db,AUTH_MODE:"demo",ADMIN_EMAIL:process.env.ADMIN_EMAIL,ADMIN_PASSWORD_HASH:process.env.ADMIN_PASSWORD_HASH,
 IMAGES:{
  async put(key,bytes){await writeFile(resolve(storage,key),bytes);},
  async get(key){try{return {body:await readFile(resolve(storage,key)) as unknown as BodyInit,contentType:"image/"+key.split(".").at(-1)};}catch{return null;}}
 }
};
const mime:Record<string,string>={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".webp":"image/webp",".png":"image/png",".woff2":"font/woff2",".woff":"font/woff"};
const port=Number(process.env.PORT||8787);
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url||"/","http://127.0.0.1:"+port);
  if(url.pathname.startsWith("/api/")){
   const chunks:Buffer[]=[];let length=0;
   for await(const chunk of req){length+=chunk.length;if(length>4*1024*1024+1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}
   const headers=new Headers();
   for(const [name,value] of Object.entries(req.headers)){if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(", "):value);}
   const request=new Request(url,{method:req.method,headers,body:req.method==="GET"||req.method==="HEAD"?undefined:Buffer.concat(chunks)});
   const response=await shop(request,settings);
   res.writeHead(response.status,Object.fromEntries(response.headers.entries()));
   res.end(Buffer.from(await response.arrayBuffer()));
   return;
  }
  const target=resolve(root,"."+decodeURIComponent(url.pathname));
  if(!target.startsWith(root+sep)&&target!==root){res.writeHead(403);res.end();return;}
  let file=target;
  let bytes;
  try{bytes=await readFile(file);}catch{file=resolve(root,"index.html");bytes=await readFile(file);}
  res.writeHead(200,{"Content-Type":mime[extname(file)]||"application/octet-stream"});res.end(bytes);
 }catch{res.writeHead(500);res.end("Local preview error");}
});
server.listen(port,"127.0.0.1",()=>console.log("Swathi local demo: http://127.0.0.1:"+port));
for(const signal of ["SIGINT","SIGTERM"] as const)process.on(signal,()=>server.close(()=>void local.pg.close().then(()=>process.exit(0))));
