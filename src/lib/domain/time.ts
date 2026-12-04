// UTC storage; display + scheduling in restaurant timezone. No external deps.

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number;
  second: number;
  weekday: number; // 0=Sun..6=Sat
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Break a UTC instant into local parts for a timezone. */
export function zonedParts(date: Date, timeZone: string): ZonedParts {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
  });
  const parts = dtf.formatToParts(date);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? "0";
  let hour = parseInt(get("hour"), 10);
  if (hour === 24) hour = 0; // some environments emit 24 for midnight
  const weekdayName = get("weekday");
  const weekday = WEEKDAYS.indexOf(weekdayName);
  return {
    year: parseInt(get("year"), 10),
    month: parseInt(get("month"), 10),
    day: parseInt(get("day"), 10),
    hour,
    minute: parseInt(get("minute"), 10),
    second: parseInt(get("second"), 10),
    weekday: weekday < 0 ? 0 : weekday,
  };
}

/** Offset in ms between the timezone-local wall clock and UTC at this instant. */
export function tzOffsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const rounded = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - rounded;
}

/** Convert a local wall-clock time in `timeZone` to a UTC Date. */
export function zonedTimeToUtc(
  parts: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number },
  timeZone: string,
): Date {
  const guess = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  );
  let utc = guess - tzOffsetMs(new Date(guess), timeZone);
  // one refinement pass for DST boundaries
  utc = guess - tzOffsetMs(new Date(utc), timeZone);
  return new Date(utc);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Local calendar date (Y/M/D) for an instant in tz. */
export function localDate(date: Date, timeZone: string): { year: number; month: number; day: number } {
  const p = zonedParts(date, timeZone);
  return { year: p.year, month: p.month, day: p.day };
}

/** Start of the next local day (00:00) in tz, returned as UTC. `delayDays`=1 => tomorrow. */
export function nextLocalMidnight(date: Date, timeZone: string, delayDays = 1): Date {
  const d = localDate(date, timeZone);
  const target = addDays(new Date(Date.UTC(d.year, d.month - 1, d.day)), delayDays);
  return zonedTimeToUtc(
    { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1, day: target.getUTCDate(), hour: 0, minute: 0 },
    timeZone,
  );
}

/** Start of local day `n` days from the local day of `date`. */
export function localMidnightOffset(date: Date, timeZone: string, offsetDays: number): Date {
  const d = localDate(date, timeZone);
  const target = addDays(new Date(Date.UTC(d.year, d.month - 1, d.day)), offsetDays);
  return zonedTimeToUtc(
    { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1, day: target.getUTCDate(), hour: 0, minute: 0 },
    timeZone,
  );
}

function parseHm(hm: string): { hour: number; minute: number } {
  const [h, m] = hm.split(":").map((x) => parseInt(x, 10));
  return { hour: h || 0, minute: m || 0 };
}

/**
 * Quiet hours: marketing only 09:00-21:00 restaurant time.
 * `start` inclusive, `end` exclusive. Returns true if `date` (UTC) is inside the window.
 */
export function isWithinQuietHours(date: Date, timeZone: string, start = "09:00", end = "21:00"): boolean {
  const p = zonedParts(date, timeZone);
  const minutesNow = p.hour * 60 + p.minute;
  const s = parseHm(start);
  const e = parseHm(end);
  const startMin = s.hour * 60 + s.minute;
  const endMin = e.hour * 60 + e.minute;
  if (startMin === endMin) return true; // no restriction
  if (startMin < endMin) return minutesNow >= startMin && minutesNow < endMin;
  // window crossing midnight
  return minutesNow >= startMin || minutesNow < endMin;
}

/** If `date` is outside quiet hours, return the next window-open instant; else return `date`. */
export function nextQuietHoursWindow(date: Date, timeZone: string, start = "09:00", end = "21:00"): Date {
  if (isWithinQuietHours(date, timeZone, start, end)) return date;
  const p = zonedParts(date, timeZone);
  const s = parseHm(start);
  const nowMin = p.hour * 60 + p.minute;
  const startMin = s.hour * 60 + s.minute;
  const base = new Date(Date.UTC(p.year, p.month - 1, p.day));
  // If we're before today's opening, open today; otherwise tomorrow.
  const dayOffset = nowMin < startMin ? 0 : 1;
  const target = addDays(base, dayOffset);
  return zonedTimeToUtc(
    { year: target.getUTCFullYear(), month: target.getUTCMonth() + 1, day: target.getUTCDate(), hour: s.hour, minute: s.minute },
    timeZone,
  );
}

// ---------- Birthday (day + month only; no year stored) ----------

export interface Birthday {
  day: number; // 1-31
  month: number; // 1-12
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Construct a UTC date for a birthday (day/month) in a given year, in restaurant tz; clamps Feb 29. */
function birthdayInYear(b: Birthday, year: number, timeZone: string): Date {
  const dim = daysInMonth(year, b.month);
  const day = Math.min(b.day, dim); // Feb 29 -> Feb 28 in non-leap years
  return zonedTimeToUtc({ year, month: b.month, day, hour: 0, minute: 0 }, timeZone);
}

/** The next occurrence of the birthday on/after `from` (restaurant-local date). */
export function nextBirthday(b: Birthday, from: Date, timeZone: string): Date {
  const { year } = localDate(from, timeZone);
  const thisYear = birthdayInYear(b, year, timeZone);
  // Compare local dates: is this year's birthday already passed (start of day)?
  const fromMidnight = localMidnightOffset(from, timeZone, 0);
  if (thisYear.getTime() >= fromMidnight.getTime()) return thisYear;
  return birthdayInYear(b, year + 1, timeZone);
}

/** Whole days between two UTC instants measured in restaurant-local dates. */
export function localDaysBetween(a: Date, b: Date, timeZone: string): number {
  const da = localDate(a, timeZone);
  const db = localDate(b, timeZone);
  const ua = Date.UTC(da.year, da.month - 1, da.day);
  const ub = Date.UTC(db.year, db.month - 1, db.day);
  return Math.round((ub - ua) / 86_400_000);
}

export function accountAgeDays(createdAt: Date, now: Date, timeZone: string): number {
  return localDaysBetween(createdAt, now, timeZone);
}

/** Format a UTC instant as restaurant-local date string YYYY-MM-DD. */
export function formatLocalDate(date: Date, timeZone: string): string {
  const { year, month, day } = localDate(date, timeZone);
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}
