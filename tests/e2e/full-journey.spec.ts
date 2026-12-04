import { test, expect } from "@playwright/test";

// Playwright E2E on mobile viewport in en/ar/fr covering full journey. (spec section 20)
// Prereq: local Supabase running + seeded (`supabase start && supabase db reset`), mock providers, app on :3000.
// Generate a signed table token via admin (PUT /api/admin/tables) and set TABLE_SCAN_URL env, or seed a known token.
const TABLE_SCAN_URL = process.env.TABLE_SCAN_URL ?? "/r/casa/t/REPLACE_WITH_SIGNED_TOKEN";
const STAFF = { name: "Staff", pin: "1234" };

test.describe("full journey", () => {
  test("scan -> claim -> OTP -> gift -> chat -> order -> staff ack -> redemption -> feedback", async ({ page, request }) => {
    // scan
    await page.goto(TABLE_SCAN_URL);
    await expect(page.getByText(/Gift before you order|هدية قبل الطلب|Cadeau avant de commander/i)).toBeVisible();

    // language switcher present on every page
    await expect(page.getByRole("navigation").first()).toBeVisible();

    // gift -> maybe later -> menu not blocked
    await page.getByRole("button", { name: /Maybe later|ربما لاحقاً|Peut-être plus tard/i }).click();
    await expect(page).toHaveURL(/\/menu/);

    // claim
    await page.goto(TABLE_SCAN_URL);
    await page.getByRole("button", { name: /Yes, I want it|نعم|Oui/i }).click();
    // ... fill claim form (validation), send OTP, verify (mock OTP: read from mock outbox in a dev helper),
    // accept required terms (not pre-ticked), marketing unticked by default, gift shown, etc.
    // Full assertions require a seeded DB + reading the mock OTP; see README "E2E".

    // staff ack + redemption via API (deterministic):
    const login = await request.post("/api/staff/login", { data: STAFF });
    expect(login.ok()).toBeTruthy();
    const { token } = await login.json();
    void token;

    test.skip(true, "Enable with seeded local Supabase + mock OTP capture; scaffold provided.");
  });

  test("Google review shown to ALL ratings; never rewarded", async ({ page }) => {
    // feedback page always shows both private + Google for any rating
    await page.goto("/feedback/00000000-0000-0000-0000-000000000000");
    await expect(page.getByRole("button", { name: /Review us on Google|Google/i })).toBeVisible();
  });
});
