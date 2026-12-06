import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

/**
 * Builds to ../public, which the Hono server already serves. One server, not two: the
 * API written for 06-build-order stays exactly as it is, and Next-style SSR never
 * enters the picture for what is a localhost control panel.
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": resolve(import.meta.dirname, "src") } },
  build: { outDir: resolve(import.meta.dirname, "../public"), emptyOutDir: true },
  server: {
    port: 5173,
    // In dev the page is served by Vite and the API by Hono; proxying keeps them
    // same-origin so EventSource works without CORS.
    proxy: { "/api": "http://127.0.0.1:4321" },
  },
});
