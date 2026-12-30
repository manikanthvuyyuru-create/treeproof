import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 120000,
    hookTimeout: 120000,
    fileParallelism: false,
    pool: "forks",
    env: {
      DB_DRIVER: "pglite",
      PGLITE_DATA_DIR: "memory",
      NODE_ENV: "test",
      JWT_ACCESS_SECRET: "test-access-secret-0123456789abcdef",
      JWT_REFRESH_SECRET: "test-refresh-secret-0123456789abcdef",
      CLIENT_ORIGIN: "http://localhost:3000",
      COOKIE_SECURE: "false",
      COOKIE_SAMESITE: "lax",
      RATE_LIMIT_MAX: "100000"
    }
  }
});
