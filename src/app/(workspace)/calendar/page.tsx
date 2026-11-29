import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, LayoutGrid, List, Plus } from "lucide-react";
import { requireWorkspace } from "@/lib/auth";
import { todayIn } from "@/lib/format";
import { applyFilters, calendarQuery, groupByDay, monthGrid, monthLabel, parseFilters, parseMonth, shiftMonth, SOURCES, type CalendarSource, type CalendarView } from "@/features/calendar/model";
import { availableSources, loadCalendarItems, loadGoogleCalendar, loadTeamCalendars } from "@/features/calendar/queries";
import { TeamCalendarsCard } from "@/features/calendar/team-calendars-card";
import { GOOGLE_RESULT, GoogleCard } from "@/features/calendar/google-card";
import { Agenda, MonthGrid } from "@/features/calendar/views";
import { SOURCE_STYLE } from "@/features/calendar/source-style";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Calendar" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const ws = await requireWorkspace();
  const params = await searchParams;
  const tz = ws.organization.timezone;
  const today = todayIn(tz);
  const month = parseMonth(one(params.month), today);
  const filters = parseFilters({ view: one(params.view), show: one(params.show), mine: one(params.mine) });
  const available = availableSources(ws);
  const shown = (filters.show ?? available).filter((s) => available.includes(s));

  const weeks = monthGrid(month);
  const range = { from: weeks[0][0], to: weeks[weeks.length - 1][6] };
  const [items, google, team] = await Promise.all([
    loadCalendarItems(ws, range, shown),
    loadGoogleCalendar(ws, range, shown.includes("google")),
    loadTeamCalendars(ws, range, shown.includes("team")),
  ]);
  // Your own calendar may also be a team calendar: show it once (as the team copy).
  const teamIds = new Set(team.statuses.map((s) => s.calendarId));
  const personal = google.state === "connected" && !(google.email && teamIds.has(google.email.toLowerCase()) && shown.includes("team")) ? google.items : [];
  const all = applyFilters([...items, ...personal, ...team.items], { ...filters, show: shown });
  const days = weeks.flat();
  const byDay = groupByDay(all, days);
  const monthDays = days.filter((d) => d.startsWith(month));

  const state = { month, view: filters.view, show: filters.show, mine: filters.mine };
  const href = (patch: Partial<typeof state>) => `/calendar${calendarQuery({ ...state, ...patch })}`;
  const toggleSource = (s: CalendarSource) => {
    const next = shown.includes(s) ? shown.filter((x) => x !== s) : [...shown, s];
    return href({ show: next.length === available.length ? null : next.length ? next : [s === "meeting" ? "task" : "meeting"] });
  };
  const viewHref = (view: CalendarView) => href({ view });
  const result = GOOGLE_RESULT[one(params.google) ?? ""];
  const chip = "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground aria-[current=page]:bg-pink-100 aria-[current=page]:text-foreground";

  const month_ = <MonthGrid weeks={weeks} byDay={byDay} month={month} today={today} agendaHref={(d) => `${href({ view: "agenda", month: d.slice(0, 7) })}#d-${d}`} newHref={(d) => `/calendar/new?date=${d}`} />;
  const agenda = <Agenda days={monthDays} byDay={byDay} today={today} />;

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Meetings, task and project dates, follow-ups and payments in one place. Times are in the organization's time zone."
        actions={
          <ButtonLink href="/calendar/new" size="md">
            <Plus aria-hidden className="size-4" />
            New meeting
          </ButtonLink>
        }
      />

      {result && (
        <p role={result.ok ? "status" : "alert"} className={`mb-4 rounded-md border px-3 py-2 text-sm ${result.ok ? "border-status-good/20 bg-status-good/8 text-status-good" : "border-status-critical/20 bg-status-critical/8 text-status-critical"}`}>
          {result.text}
        </p>
      )}
      <div className="mb-4">
        <GoogleCard google={google} timeZone={tz} isAdmin={ws.role === "admin"} />
      </div>
      <div className="mb-4">
        <TeamCalendarsCard
          statuses={team.statuses}
          loaded={team.loaded}
          isAdmin={ws.role === "admin"}
          canAdd={google.state === "connected" || google.state === "error"}
          googleReady={google.state !== "not_configured"}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav aria-label="Month" className="flex items-center gap-1">
          <Link href={href({ month: shiftMonth(month, -1) })} className="flex size-9 items-center justify-center rounded-md border border-border bg-card hover:bg-accent">
            <ChevronLeft aria-hidden className="size-4" />
            <span className="sr-only">Previous month</span>
          </Link>
          <Link href={href({ month: today.slice(0, 7) })} className="flex h-9 items-center rounded-md border border-border bg-card px-3 text-[13px] font-semibold hover:bg-accent">
            Today
          </Link>
          <Link href={href({ month: shiftMonth(month, 1) })} className="flex size-9 items-center justify-center rounded-md border border-border bg-card hover:bg-accent">
            <ChevronRight aria-hidden className="size-4" />
            <span className="sr-only">Next month</span>
          </Link>
        </nav>
        <h2 className="text-lg font-bold" aria-live="polite">
          {monthLabel(month)}
        </h2>
        <nav aria-label="View" className="ml-auto inline-flex gap-1 rounded-lg border border-border bg-card p-1">
          <Link href={viewHref("month")} aria-current={filters.view === "month" ? "page" : undefined} className={chip}>
            <LayoutGrid aria-hidden className="size-3.5" />
            Month
          </Link>
          <Link href={viewHref("agenda")} aria-current={filters.view === "agenda" ? "page" : undefined} className={chip}>
            <List aria-hidden className="size-3.5" />
            Agenda
          </Link>
        </nav>
      </div>

      <nav aria-label="Show on the calendar" className="mb-5 flex flex-wrap items-center gap-1.5">
        {SOURCES.filter((s) => available.includes(s.key)).map((s) => {
          const on = shown.includes(s.key);
          const Icon = SOURCE_STYLE[s.key].icon;
          return (
            <Link
              key={s.key}
              href={toggleSource(s.key)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium ${on ? "border-primary/40 bg-pink-100 text-foreground" : "border-border bg-card text-muted-foreground line-through decoration-1 hover:text-foreground"}`}
            >
              {on ? <Check aria-hidden className="size-3.5 text-primary" /> : <Icon aria-hidden className="size-3.5" />}
              {s.label}
              <span className="sr-only">{on ? " (shown, select to hide)" : " (hidden, select to show)"}</span>
            </Link>
          );
        })}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <Link
          href={href({ mine: !filters.mine })}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-medium ${filters.mine ? "border-primary/40 bg-pink-100" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}
        >
          {filters.mine && <Check aria-hidden className="size-3.5 text-primary" />}
          Only mine
          <span className="sr-only">{filters.mine ? " (on)" : " (off)"}</span>
        </Link>
      </nav>

      {filters.view === "agenda" ? (
        agenda
      ) : filters.view === "month" ? (
        <div className="overflow-x-auto">
          <div className="min-w-[720px]">{month_}</div>
        </div>
      ) : (
        <>
          <div className="hidden md:block">{month_}</div>
          <div className="md:hidden">{agenda}</div>
        </>
      )}
    </>
  );
}
