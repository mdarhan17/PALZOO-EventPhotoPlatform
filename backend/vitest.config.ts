import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["test/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 120_000, fileParallelism: false, env: { NODE_ENV: "test", LOCAL_STORAGE_DIR: "/tmp/palzoo-test-storage", AI_SERVICE_URL: process.env.TEST_AI_URL ?? "" } } });
