import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export default defineConfig({
  plugins: [react()],
  envDir: repoRoot,
  resolve: {
    // One Firebase copy shared with @voice-iot-waiter/firebase-data (avoids broken instanceof).
    dedupe: ["firebase"],
  },
  server: {
    host: "0.0.0.0",
    port: 5174,
    strictPort: true,
    // Locally mirror Hosting: /device/* and /g/* stay on this origin.
    // Proxy targets stay on loopback. Phones reach them through this server,
    // so the browser origin — and generated QR URLs — remain the LAN address.
    proxy: {
      "/g": {
        target: "http://127.0.0.1:5175",
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
