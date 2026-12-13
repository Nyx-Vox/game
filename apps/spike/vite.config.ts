import { defineConfig } from "vite";

export default defineConfig({
  // Local only. `--host` lets a phone on the same Wi-Fi open the dev server.
  server: { port: 5173, strictPort: false },
  build: { target: "es2022", sourcemap: false, chunkSizeWarningLimit: 8000 },
});
