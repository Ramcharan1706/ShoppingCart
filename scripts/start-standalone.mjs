import { copyFileSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import "./sites-env.mjs";
const dir = "dist/standalone";
if (!existsSync(dir + "/wrangler.json"))
  throw Error(
    "Run npm run build:standalone, npm run standalone:config first.",
  );
if (existsSync(".dev.vars")) copyFileSync(".dev.vars", dir + "/.dev.vars");
else rmSync(dir + "/.dev.vars", { force: true });
const run = spawnSync(
  process.execPath,
  [
    "./node_modules/wrangler/bin/wrangler.js",
    "dev",
    "--config",
    dir + "/wrangler.json",
    "--local",
    "--ip",
    "127.0.0.1",
    "--inspector-port",
    "0",
    ...process.argv.slice(2),
  ],
  { stdio: "inherit" },
);
process.exit(run.status ?? 1);
