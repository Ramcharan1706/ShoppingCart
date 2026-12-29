import { existsSync, mkdirSync, writeFileSync } from "node:fs";
const production = process.argv.includes("--remote");
if (!existsSync("dist/standalone/public/index.html")) throw Error("Run npm run build first.");
const config = {
  name: process.env.SWATHI_WORKER_NAME || "swathi-store",
  main: "../../worker/standalone.ts",
  compatibility_date: "2026-05-15",
  compatibility_flags: ["nodejs_compat"],
  assets: {directory:"./public", binding:"ASSETS", not_found_handling:"single-page-application", run_worker_first:["/api/*"]},
  vars: {AUTH_MODE:"managed",OPEN_CHECKOUT: production && process.env.SWATHI_OPEN_CHECKOUT==="true" ? "true" : "false"},
  keep_vars:true, // Preserve dashboard-managed production settings on deployments.
  observability:{enabled:true,head_sampling_rate:1}
};
mkdirSync("dist/standalone",{recursive:true});
writeFileSync("dist/standalone/wrangler.json",JSON.stringify(config,null,2));
console.log("Generated dist/standalone/wrangler.json");
