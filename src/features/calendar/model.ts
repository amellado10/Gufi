// Calendar model: what can appear on the calendar, the month grid and the URL-driven filters.
// Pure functions only (shared by the server page and tests).

import { addDays } from "@/lib/format";

export type CalendarSource = "meeting" | "google" | "team" | "task" | "project" | "deal" | "proposal" | "payment";

export const SOURCES: { key: CalendarSource; label: string }[] = [
  { key: "meeting", label: "Meetings" },
  { key: "google", label: "Google Calendar" },
  { key: "team", label: "Team calendars" },
  { key: "task", label: "Tasks" },
  { key: "project", label: "Projects" },
  { key: "deal", label: "Deals" },
  { key: "proposal", label: "Proposals" },
  { key: "payment", label: "Payments" },
];

export type CalendarItem = {
  id: string;
  source: CalendarSource;
  kindLabel: string; // "Task due", "Project starts"… shown with the item, so colour never carries meaning alone
  title: string;
  subtitle?: string | null;
  day: string; // first day, in the organization's time zone (YYYY-MM-DD)
  endDay?: string; // last day, for meetings over several days
  startsAt?: string | null; // timed items (UTC ISO); null/undefined = whole day
  time?: string | null; // "9:30 AM – 10:30 AM", already in the org time zone
  href?: string | null;
  external?: boolean; // href leaves Güfi OS (Google Calendar)
  mine: boolean;
  isPrivate?: boolean;
};

// "2026-12" for a valid month param, otherwise the month of `today`.
export function parseMonth(param: string | undefined | null, today: string): string {
  if (param && /^\d{4}-(0[1-9]|1[0-2])$/.test(param)) {
    const year = Number(param.slice(0, 4));
    if (year >= 2000 && year <= 2100) return param;
  }
  return today.slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

export function monthLabel(month: string): string {
  return new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

// Weeks (Sunday → Saturday) covering the whole month.
export function monthGrid(month: string): string[][] {
  const first = `${month}-01`;
  const startWeekday = new Date(`${first}T12:00:00Z`).getUTCDay();
  let day = addDays(first, -startWeekday);
  const next = `${shiftMonth(month, 1)}-01`;
  const weeks: string[][] = [];
  while (day < next) {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(day);
      day = addDays(day, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

export type CalendarView = "month" | "agenda";

export type CalendarFilters = { view: CalendarView | null; show: CalendarSource[] | null; mine: boolean };

export function parseFilters(params: { view?: string; show?: string; mine?: string }): CalendarFilters {
  const view = params.view === "agenda" || params.view === "month" ? params.view : null;
  const show = params.show
    ? params.show
        .split(",")
        .filter((s): s is CalendarSource => SOURCES.some((x) => x.key === s))
    : null;
  return { view, show: show && show.length ? [...new Set(show)] : null, mine: params.mine === "1" };
}

// Query string for a calendar URL, leaving out defaults.
export function calendarQuery(state: { month: string; view?: CalendarView | null; show?: CalendarSource[] | null; mine?: boolean }): string {
  const q = new URLSearchParams();
  q.set("month", state.month);
  if (state.view) q.set("view", state.view);
  if (state.show?.length) q.set("show", state.show.join(","));
  if (state.mine) q.set("mine", "1");
  return `?${q.toString()}`;
}

export function applyFilters(items: CalendarItem[], filters: CalendarFilters): CalendarItem[] {
  return items.filter((i) => (!filters.show || filters.show.includes(i.source)) && (!filters.mine || i.mine));
}

// Items per day for the given days; multi-day items appear on each of their days.
export function groupByDay(items: CalendarItem[], days: string[]): Map<string, CalendarItem[]> {
  const map = new Map<string, CalendarItem[]>(days.map((d) => [d, []]));
  const first = days[0];
  const last = days[days.length - 1];
  for (const item of items) {
    const end = item.endDay && item.endDay > item.day ? item.endDay : item.day;
    let d = item.day < first ? first : item.day;
    while (d <= end && d <= last) {
      map.get(d)?.push(item);
      d = addDays(d, 1);
    }
  }
  for (const list of map.values()) list.sort(compareItems);
  return map;
}

// Whole-day items first, then by start time, then title.
export function compareItems(a: CalendarItem, b: CalendarItem): number {
  const ta = a.startsAt ?? "";
  const tb = b.startsAt ?? "";
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.title.localeCompare(b.title);
}
