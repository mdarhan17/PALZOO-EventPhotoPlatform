import { defineConfig } from "tsup";
export default defineConfig({ entry: ["src/server.ts", "src/worker.ts", "src/seed/seed.ts"], format: ["esm"], target: "node20", clean: true, noExternal: ["@palzoo/shared"] });
