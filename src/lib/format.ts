// Display formatting. Dates are stored as UTC timestamps or plain calendar dates
// ("2026-11-27"); they are shown in the organization's time zone.

// Today's calendar date in a time zone, as "YYYY-MM-DD".
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// "2026-11-27" → "Nov 27" (adds the year when it isn't `today`'s year)
export function formatDay(day: string | null | undefined, today?: string): string {
  if (!day) return "—";
  const d = new Date(`${day}T12:00:00Z`);
  const sameYear = today ? today.slice(0, 4) === day.slice(0, 4) : false;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" });
}

// "Thursday, November 27"
export function longDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
}

// A moment in the organization's time zone: "Nov 27, 9:15 AM"
export function formatMoment(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Whole days from `from` to `to` (calendar dates). Negative when `to` is earlier.
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function initials(name: string | null | undefined, email?: string): string {
  const source = (name ?? "").trim() || (email ?? "").split("@")[0];
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

export function personName(p: { full_name: string | null; email: string } | null | undefined): string {
  if (!p) return "—";
  return p.full_name?.trim() || p.email;
}

// Wall-clock parts of a moment in a time zone.
function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), m: get("month"), d: get("day"), h: get("hour"), min: get("minute"), s: get("second") };
}

// Offset of a time zone from UTC at a moment, in minutes (Panama: -300).
function zoneOffsetMinutes(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  return (Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - (date.getTime() - date.getUTCMilliseconds())) / 60_000;
}

// A wall-clock time in a time zone ("2026-12-02T10:30" or "2026-12-02") → UTC ISO string.
// Handles daylight saving: the offset is re-checked at the resulting moment.
export function zonedTimeToUtc(local: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(local);
  if (!m) throw new Error(`Not a date/time: ${local}`);
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0));
  let guess = asUtc - zoneOffsetMinutes(new Date(asUtc), timeZone) * 60_000;
  guess = asUtc - zoneOffsetMinutes(new Date(guess), timeZone) * 60_000;
  return new Date(guess).toISOString();
}

// A UTC moment → wall-clock "YYYY-MM-DDTHH:mm" in a time zone (for <input type="datetime-local">).
export function utcToZonedInput(iso: string, timeZone: string): string {
  const p = zonedParts(new Date(iso), timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}`;
}

// The calendar date of a UTC moment in a time zone.
export function dayIn(iso: string, timeZone: string): string {
  return utcToZonedInput(iso, timeZone).slice(0, 10);
}

// "9:30 AM" in a time zone.
export function formatTime(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
}
