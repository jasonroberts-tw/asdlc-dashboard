import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["e2e/**/*.e2e.ts"],
    // Each test runs bd several times and waits for the board to notice.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
