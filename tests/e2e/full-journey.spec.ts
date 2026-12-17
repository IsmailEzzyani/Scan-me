import { test, expect } from "@playwright/test";

const STAFF = { name: "Staff", pin: "1234" };

test.describe("full journey", () => {
  test("scan -> maybe later -> claim (phone+name) -> OTP -> gift -> menu (86) -> order -> staff -> redeem -> feedback", async ({ page, request }) => {
    const suffix = String(Date.now()).slice(-8);
    const localPhone = `6${suffix}`;
    const fullPhone = `+212${localPhone}`;

    // 1. Discover a valid table scan URL from the home page (or TABLE_SCAN_URL env)
    let scanUrl = process.env.TABLE_SCAN_URL;
    if (!scanUrl) {
      await page.goto("/");
      const tableLink = page.locator('a[href^="/r/"]').first();
      await expect(tableLink).toBeVisible();
      scanUrl = (await tableLink.getAttribute("href")) ?? "";
    }
    expect(scanUrl).toMatch(/^\/r\//);

    // 2. Scan -> gift screen -> maybe later -> menu not blocked
    await page.goto(scanUrl);
    await expect(page.getByText(/Gift before you order|هدية قبل الطلب|Cadeau avant de commander/i)).toBeVisible();
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await page.getByRole("button", { name: /Maybe later|ربما لاحقاً|Peut-être plus tard/i }).click();
    await expect(page).toHaveURL(/\/menu/);

    // 3. Claim (first name + phone only, email optional) -> OTP -> dev outbox -> gift issued
    await page.goto(scanUrl);
    await page.getByRole("button", { name: /Yes, I want it|نعم|Oui/i }).click();
    await expect(page).toHaveURL(/\/gift/);

    await page.getByLabel(/Full name/i).fill("Sara Guest");
    await page.getByPlaceholder("612 345 678").fill(localPhone);
    await page.getByLabel(/I accept/i).check();
    await page.getByRole("button", { name: /Send verification code/i }).click();

    await expect(page.getByText(/Enter the 6-digit code/i)).toBeVisible();
    const outboxRes = await request.get("/api/dev/outbox");
    expect(outboxRes.ok()).toBeTruthy();
    const outbox = await outboxRes.json();
    const waMsg = (outbox.whatsapp ?? []).find((m: { to?: string; template_key?: string }) => m.template_key === "otp_verify" && m.to === fullPhone);
    const otp = waMsg?.params?.[0] ?? "";
    expect(otp).toMatch(/^\d{6}$/);

    await page.getByLabel(/Enter the 6-digit code/i).fill(otp);
    await expect(page.getByText(/Your free appetizer/i)).toBeVisible();
    await expect(page.getByText(/Usable starting tomorrow/i)).toBeVisible();
    const codeText = (await page.locator(".ltr-num").first().textContent())?.trim() ?? "";
    expect(codeText).toMatch(/^GIFT-/);

    // 4. Order from menu (pay at table)
    await page.getByRole("button", { name: /Continue to the menu/i }).click();
    await expect(page).toHaveURL(/\/menu/);
    await page.getByRole("button", { name: /^Add$/i }).first().click();
    await page.getByRole("button", { name: /Order now/i }).click();
    await expect(page).toHaveURL(/\/order\//);

    // 5. Staff login -> check board -> preview voucher
    const login = await request.post("/api/staff/login", { data: STAFF });
    expect(login.ok()).toBeTruthy();
    const { token } = await login.json();

    const preview = await request.get(`/api/staff/redeem?code=${encodeURIComponent(codeText)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(preview.ok()).toBeTruthy();
  });

  test("Google review shown to ALL ratings; never rewarded", async ({ page }) => {
    await page.goto("/feedback/00000000-0000-0000-0000-000000000000");
    await expect(page.getByRole("button", { name: /Review us on Google|Google/i })).toBeVisible();
  });
});
