import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  retries: 0,
  use: {
    baseURL: "http://localhost:3100",
    headless: true,
  },
  webServer: [
    {
      command: "pnpm --filter @studyyatra/api exec tsx src/test/e2eTestHarness.ts",
      url: "http://127.0.0.1:4100/healthz",
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command:
        "rm -rf apps/web/.next/standalone/apps/web/.next/static apps/web/.next/standalone/apps/web/public && cp -R apps/web/.next/static apps/web/.next/standalone/apps/web/.next/static && cp -R apps/web/public apps/web/.next/standalone/apps/web/public && PORT=3100 HOSTNAME=0.0.0.0 API_INTERNAL_URL=http://127.0.0.1:4100 AUTH_SECRET=test_auth_secret_at_least_32_characters_long_123 INTERNAL_AUTH_SECRET=test_internal_secret_at_least_32_characters_long_456 AUTH_GOOGLE_ID=e2e-google-client-id AUTH_GOOGLE_SECRET=e2e-google-client-secret AUTH_GOOGLE_ISSUER=http://127.0.0.1:4200 AUTH_URL=http://localhost:3100 AUTH_TRUST_HOST=true node apps/web/.next/standalone/apps/web/server.js",
      url: "http://localhost:3100/login",
      reuseExistingServer: false,
      timeout: 30_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});
