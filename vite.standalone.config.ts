import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
const path = (name: string) => fileURLToPath(new URL(name, import.meta.url));
// In standalone deployments the SPA is served directly by Workers Static Assets,
// bypassing server-side rendering and keeping Worker invocations limited to APIs.
export default defineConfig({
  root: path("./standalone/"),
  publicDir: path("./public/"),
  plugins: [react()],
  build: { outDir: path("./dist/standalone/public/"), emptyOutDir: true },
});
