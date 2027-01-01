import { defineConfig } from "vitest/config";

// Many tests start Git several times. That is slow on Windows, where the normal limit of 5 seconds is too short.
export default defineConfig({ test: { testTimeout: 30_000 } });
