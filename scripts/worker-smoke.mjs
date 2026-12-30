import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
const dir=resolve("dist/worker-check");
const run=(args)=>{
  const result=spawnSync(process.execPath,args,{stdio:"inherit"});
  if(result.status!==0)process.exit(result.status??1);
};
run(["node_modules/wrangler/bin/wrangler.js","deploy","--config","dist/standalone/wrangler.json","--dry-run","--outdir",dir]);
run(["--import","tsx","tests/worker-runtime.mjs",resolve(dir,"standalone.js")]);
run(["--import","tsx","tests/worker-runtime.mjs",resolve(dir,"standalone.js"),"--no-otp"]);
