import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
    // One in-memory MongoDB per file; run files sequentially to keep memory flat.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000, // the first run downloads the mongod binary
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/cli/**", "src/database/**", "src/main.ts"],
    },
  },
});
