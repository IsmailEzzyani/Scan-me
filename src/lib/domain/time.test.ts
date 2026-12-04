import { describe, it, expect } from "vitest";
import { isWithinQuietHours, nextQuietHoursWindow, nextBirthday, localDaysBetween, accountAgeDays, zonedTimeToUtc, formatLocalDate, type Birthday } from "./time";

describe("quiet hours 09:00-21:00", () => {
  it("inside", () => { expect(isWithinQuietHours(new Date("2026-06-15T12:00:00Z"), "UTC")).toBe(true); expect(isWithinQuietHours(new Date("2026-06-15T09:00:00Z"), "UTC")).toBe(true); });
  it("outside", () => { expect(isWithinQuietHours(new Date("2026-06-15T08:59:00Z"), "UTC")).toBe(false); expect(isWithinQuietHours(new Date("2026-06-15T21:00:00Z"), "UTC")).toBe(false); expect(isWithinQuietHours(new Date("2026-06-15T23:00:00Z"), "UTC")).toBe(false); });
  it("timezone aware", () => expect(isWithinQuietHours(new Date("2026-06-15T14:00:00Z"), "America/New_York")).toBe(true)); // 10:00 EDT
  it("next window opens 09:00", () => { const n = nextQuietHoursWindow(new Date("2026-06-15T05:00:00Z"), "UTC"); expect(n.toISOString()).toBe("2026-06-15T09:00:00.000Z"); });
  it("after end -> next day 09:00", () => { const n = nextQuietHoursWindow(new Date("2026-06-15T22:00:00Z"), "UTC"); expect(n.toISOString()).toBe("2026-06-16T09:00:00.000Z"); });
});

describe("birthday (day + month only)", () => {
  const tz = "UTC";
  it("next occurrence this year then next year", () => {
    const b: Birthday = { day: 20, month: 6 };
    expect(formatLocalDate(nextBirthday(b, new Date("2026-06-15T00:00:00Z"), tz), tz)).toBe("2026-06-20");
    expect(formatLocalDate(nextBirthday(b, new Date("2026-06-21T00:00:00Z"), tz), tz)).toBe("2027-06-20");
  });
  it("Feb 29 clamps to Feb 28 in non-leap years", () => {
    const b: Birthday = { day: 29, month: 2 };
    expect(formatLocalDate(nextBirthday(b, new Date("2026-01-01T00:00:00Z"), tz), tz)).toBe("2026-02-28");
  });
});

describe("account age", () => {
  it("local-day based", () => expect(accountAgeDays(new Date("2026-06-01T00:00:00Z"), new Date("2026-06-15T12:00:00Z"), "UTC")).toBe(14));
  it("localDaysBetween", () => expect(localDaysBetween(new Date("2026-06-15T00:00:00Z"), new Date("2026-06-16T00:00:00Z"), "UTC")).toBe(1));
});

describe("tz conversion", () => {
  it("zonedTimeToUtc", () => expect(zonedTimeToUtc({ year: 2026, month: 6, day: 15, hour: 0, minute: 0 }, "UTC").toISOString()).toBe("2026-06-15T00:00:00.000Z"));
});
