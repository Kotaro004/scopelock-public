import { defineConfig } from "@playwright/test";

const worker = Boolean(process.env.TEST_WORKER);
// Exige Supabase local y un build con sus variables públicas. Ver tests/backend/README.md.
const integration = Boolean(process.env.TEST_INTEGRATION);
const baseURL = worker ? "http://127.0.0.1:8787" : "http://127.0.0.1:3000";

export default defineConfig({
  testDir: integration ? "./e2e/integration" : "./e2e",
  testIgnore: integration ? [] : "integration/**",
  // La integración comparte una base de datos y revoca membresías: se ejecuta en serie.
  workers: integration ? 1 : undefined,
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: worker
      ? "npm run preview:worker"
      : integration
        ? "npm run start -- --hostname 127.0.0.1"
        : "npm run dev -- --hostname 127.0.0.1",
    // Las pruebas con mocks no deben heredar un .env.local que apunte a Supabase.
    env: integration ? {} : { NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "" },
    url: baseURL,
    reuseExistingServer: integration,
    timeout: 120_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
});
