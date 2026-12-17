// Job: daily-birthday (09:00 restaurant time). Issue birthday vouchers + messages. (spec section 6 + 8 + 15)
import { adminClient } from "@/lib/db/supabase";
import { resolveConfig } from "@/lib/domain/config";
import { birthdayEligibility, birthdayCalendarYear } from "@/lib/domain/voucher";
import { nextBirthday, localMidnightOffset, addDays, localDaysBetween, formatLocalDate, type Birthday } from "@/lib/domain/time";
import { generateVoucherCode } from "@/lib/domain/codes";
import { birthdaySchedule } from "@/lib/domain/retention";
import { formatMoney } from "@/lib/domain/money";

export async function runDailyBirthday(now = new Date()) {
  const db = adminClient();
  const { data: restaurants } = await db.from("restaurants").select("*");
  let issued = 0;

  for (const r of restaurants ?? []) {
    const cfg = resolveConfig(r.config);
    if (!cfg.birthday_enabled) continue;
    const restaurantTz = r.timezone ?? "UTC";

    // customers with a birthday set (opt-in)
    const { data: customers } = await db
      .from("customers")
      .select("*")
      .eq("restaurant_id", r.id)
      .is("deleted_at", null);

    for (const c of customers ?? []) {
      const bDay = (c as { birth_day?: number | null }).birth_day ?? c.birthday_day;
      const bMonth = (c as { birth_month?: number | null }).birth_month ?? c.birthday_month;
      const optIn = (c as { birthday_opt_in?: boolean | null }).birthday_opt_in;
      if (!bDay || !bMonth || optIn === false) continue;

      const tz = (c as { timezone?: string | null }).timezone || restaurantTz;
      const year = birthdayCalendarYear(now, tz);
      const b: Birthday = { day: bDay, month: bMonth };
      const bdayStart = nextBirthday(b, now, tz);
      const issuanceDay = localMidnightOffset(bdayStart, tz, -cfg.birthday_lead_days);
      // is today the issuance day (local)?
      if (localDaysBetween(issuanceDay, now, tz) !== 0) continue;

      // marketing consent for announcement (voucher can still be created; message guarded at send time)
      const { data: consents } = await db.from("consents").select("*").eq("customer_id", c.id).eq("purpose", "marketing");
      const hasMarketing = (consents ?? []).some((x) => x.granted_at && !x.revoked_at);

      // already issued this calendar year?
      const { data: existing } = await db
        .from("vouchers")
        .select("id,created_at")
        .eq("customer_id", c.id)
        .eq("type", "birthday")
        .gte("created_at", `${year}-01-01T00:00:00Z`);
      const alreadyIssuedThisYear = (existing ?? []).some((v) => birthdayCalendarYear(new Date(v.created_at), tz) === year);

      const eligibility = birthdayEligibility({
        birthdayDay: c.birthday_day,
        birthdayMonth: c.birthday_month,
        accountCreatedAt: new Date(c.created_at),
        now,
        timeZone: tz,
        marketingConsent: hasMarketing,
        alreadyIssuedThisYear,
        minAccountAgeDays: cfg.birthday_min_account_age_days,
        birthdayEnabled: cfg.birthday_enabled,
      });
      if (!eligibility.eligible) continue;

      const validFrom = bdayStart;
      const validTo = addDays(bdayStart, cfg.birthday_valid_days);
      const code = await generateVoucherCode("birthday", async (candidate) => {
        const { data } = await db.from("vouchers").select("id").eq("code", candidate).maybeSingle();
        return !!data;
      });
      const benefitValue = cfg.birthday_benefit_percent;
      const maxDiscount = cfg.birthday_max_discount_amount;

      const { data: voucher } = await db
        .from("vouchers")
        .insert({
          restaurant_id: r.id,
          customer_id: c.id,
          type: "birthday",
          benefit_type: "percent",
          benefit_value: benefitValue,
          code,
          status: "scheduled",
          valid_from: validFrom.toISOString(),
          expires_at: validTo.toISOString(),
          rules: { max_discount: maxDiscount || null, applies_to: "food" },
          source_ref: `birthday:${year}`,
        })
        .select("id")
        .maybeSingle();

      // schedule marketing message (send guards applied at send time). Only if marketing consent.
      if (voucher && hasMarketing) {
        const benefitText = `${benefitValue}% off food${maxDiscount ? ` up to ${formatMoney(maxDiscount, r.currency ?? "USD")}` : ""}`;
        const sched = birthdaySchedule({
          voucherId: voucher.id,
          birthday: b,
          birthdayStart: validFrom,
          validDays: cfg.birthday_valid_days,
          restaurantName: r.name,
          firstName: firstName(c.name),
          benefitText,
          code,
          channel: "whatsapp",
          messageAt: now,
        });
        sched.params.from = formatLocalDate(validFrom, tz);
        sched.params.to = formatLocalDate(validTo, tz);
        sched.params.voucher_id = voucher.id;
        await db.from("scheduled_messages").insert({
          restaurant_id: r.id,
          customer_id: c.id,
          template_key: sched.template_key,
          params: sched.params,
          channel: sched.channel,
          scheduled_for: sched.scheduled_for.toISOString(),
          status: "scheduled",
          idempotency_key: sched.idempotency_key,
          category: "marketing",
        });
      }

      await db.from("audit_log").insert({ actor: "system", action: "voucher.create", entity: "vouchers", entity_id: voucher?.id ?? null, diff: { type: "birthday" } });
      issued++;
    }
  }
  return { issued };
}

function firstName(name: string | null): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}
