import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import path from "node:path";
const api = process.env.API_PROXY ?? "http://localhost:4000";
export default defineConfig({
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  server: { port: 5173, proxy: { "/api": { target: api, ws: true } } },
  preview: { port: 5173, proxy: { "/api": { target: api, ws: true } } },
  test: { environment: "jsdom", include: ["test/**/*.test.tsx"], setupFiles: ["test/setup.ts"] },
});
