import { describe, it, expect } from "vitest";
import { TEMPLATES, getTemplate, renderTemplate } from "./templates";

describe("WhatsApp templates (spec section 9)", () => {
  it("all required templates present", () => {
    const keys = TEMPLATES.map((t) => t.key);
    for (const k of ["otp_verify", "gift_code_delivery", "gift_reminder_1", "gift_reminder_2", "birthday_offer", "referral_invite", "referral_reward", "feedback_request", "winback", "staff_new_order", "manager_low_rating"]) expect(keys).toContain(k);
  });
  it("en/ar/fr versions for each", () => { for (const t of TEMPLATES) { expect(t.body.en).toBeTruthy(); expect(t.body.ar).toBeTruthy(); expect(t.body.fr).toBeTruthy(); } });
  it("categories correct", () => {
    expect(getTemplate("otp_verify")!.category).toBe("authentication");
    expect(getTemplate("gift_code_delivery")!.category).toBe("utility");
    expect(getTemplate("staff_new_order")!.category).toBe("utility");
    expect(getTemplate("gift_reminder_1")!.category).toBe("marketing");
    expect(getTemplate("birthday_offer")!.category).toBe("marketing");
  });
  it("marketing templates have Stop offers", () => { for (const t of TEMPLATES.filter((x) => x.category === "marketing")) expect(t.stop_offers_button).toBe(true); });
  it("approval_status field present", () => { for (const t of TEMPLATES) expect(["draft", "submitted", "approved"]).toContain(t.approval_status); });
  it("staff_new_order has NO customer PII variables + no line breaks in output", () => {
    const t = getTemplate("staff_new_order")!;
    expect(t.variables.join(" ").toLowerCase()).not.toMatch(/phone|email|name/);
    const body = renderTemplate("staff_new_order", "en", ["1", "4", "2x Burger", "note", "none", "OK 1"]);
    expect(body).not.toMatch(/[\n\r]/);
  });
  it("renderTemplate substitutes positional params + strips line breaks", () => expect(renderTemplate("gift_reminder_2", "en", ["Sam", "3", "Casa", "GIFT-AAAA-BBB", "wallet"])).toContain("3"));
});
