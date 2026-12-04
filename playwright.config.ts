import { defineConfig, devices } from "@playwright/test";

// Mobile viewport E2E in en/ar/fr. Requires local Supabase seeded + app running. (spec section 20)
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  fullyParallel: false,
  retries: 1,
  use: { baseURL: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000", ...devices["iPhone 13"] },
  projects: [
    { name: "en", use: { locale: "en" } },
    { name: "ar", use: { locale: "ar" } },
    { name: "fr", use: { locale: "fr" } },
  ],
  webServer: { command: "npm run dev", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000 },
});
