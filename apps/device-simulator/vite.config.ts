import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export default defineConfig({
  plugins: [react()],
  envDir: repoRoot,
  // Match Firebase Hosting path so Auth is shared with the manager on the same origin.
  base: "/device/",
  resolve: {
    // One Firebase copy shared with @voice-iot-waiter/firebase-data (avoids broken instanceof).
    dedupe: ["firebase"],
  },
  server: { host: "0.0.0.0", port: 5173, strictPort: true },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
