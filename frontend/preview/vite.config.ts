import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import path from "node:path";
const src = path.resolve(import.meta.dirname, "../src");
export default defineConfig({ root: import.meta.dirname, plugins: [react(), tailwind(), viteSingleFile()], resolve: { alias: { "@": src } }, define: { "import.meta.env.VITE_PREVIEW": "true" }, build: { outDir: "../dist-preview", emptyOutDir: true, assetsInlineLimit: 1e8 } });
