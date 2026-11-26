import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export default defineConfig({
  plugins: [react()],
  envDir: repoRoot,
  base: "/g/",
  resolve: {
    dedupe: ["firebase"],
  },
  server: { host: "0.0.0.0", port: 5175, strictPort: true },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
