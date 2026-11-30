import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/stubs/server-only.ts", import.meta.url)),
    },
  },
  // Each database test file starts its own in-memory Postgres and applies every migration; cap
  // parallelism and allow slack so the suite stays reliable when the machine is busy.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 60_000, hookTimeout: 180_000, maxWorkers: 4 },
});
