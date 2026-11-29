import Link from "next/link";
import { CalendarDays, ExternalLink, Lock } from "lucide-react";
import { longDay } from "@/lib/format";
import { EmptyState } from "@/components/ui/empty-state";
import type { CalendarItem } from "./model";
import { SOURCE_STYLE } from "./source-style";

const WEEKDAYS = [
  ["Sun", "Sunday"],
  ["Mon", "Monday"],
  ["Tue", "Tuesday"],
  ["Wed", "Wednesday"],
  ["Thu", "Thursday"],
  ["Fri", "Friday"],
  ["Sat", "Saturday"],
];
const MAX_PER_DAY = 3;

function ItemLink({ item, className, children }: { item: CalendarItem; className: string; children: React.ReactNode }) {
  if (!item.href) return <span className={className}>{children}</span>;
  if (item.external) {
    return (
      <a href={item.href} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
        <span className="sr-only"> (opens Google Calendar)</span>
      </a>
    );
  }
  return (
    <Link href={item.href} className={className}>
      {children}
    </Link>
  );
}

function Chip({ item }: { item: CalendarItem }) {
  const s = SOURCE_STYLE[item.source];
  const timeShort = item.time?.split(" – ")[0];
  return (
    <ItemLink item={item} className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[11.5px] leading-tight font-medium ${s.chip}`}>
      <s.icon aria-hidden className="size-3 shrink-0" />
      <span className="sr-only">{item.kindLabel}: </span>
      {timeShort && <span className="tabular shrink-0 opacity-85">{timeShort}</span>}
      <span className="truncate">{item.title}</span>
      {item.isPrivate && <Lock aria-label="Private" className="size-3 shrink-0" />}
    </ItemLink>
  );
}

export function MonthGrid({
  weeks,
  byDay,
  month,
  today,
  agendaHref,
  newHref,
}: {
  weeks: string[][];
  byDay: Map<string, CalendarItem[]>;
  month: string;
  today: string;
  agendaHref: (day: string) => string;
  newHref: (day: string) => string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
      <table className="w-full table-fixed border-collapse">
        <caption className="sr-only">Month view. Each day lists its meetings and dates.</caption>
        <thead>
          <tr>
            {WEEKDAYS.map(([short, long]) => (
              <th key={short} scope="col" className="border-b border-border bg-muted px-2 py-2 text-left text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                <abbr title={long} className="no-underline">
                  {short}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]}>
              {week.map((day) => {
                const items = byDay.get(day) ?? [];
                const inMonth = day.startsWith(month);
                const isToday = day === today;
                return (
                  <td key={day} className={`h-28 border-r border-b border-border align-top last:border-r-0 ${inMonth ? "" : "bg-pink-25"}`}>
                    <div className="flex h-full flex-col gap-1 p-1.5">
                      <div className="flex items-center justify-between">
                        <Link
                          href={agendaHref(day)}
                          aria-label={`${longDay(day)}${isToday ? " (today)" : ""}, ${items.length} item${items.length === 1 ? "" : "s"}`}
                          className={`tabular flex size-6 items-center justify-center rounded-full text-xs font-semibold hover:bg-accent ${
                            isToday ? "bg-primary text-primary-foreground hover:bg-primary-hover" : inMonth ? "" : "text-muted-foreground"
                          }`}
                        >
                          {Number(day.slice(8))}
                        </Link>
                        <Link href={newHref(day)} className="rounded px-1.5 text-sm leading-none text-muted-foreground/70 hover:bg-accent hover:text-link">
                          + <span className="sr-only">New meeting on {longDay(day)}</span>
                        </Link>
                      </div>
                      <ul className="flex min-w-0 flex-col gap-0.5">
                        {items.slice(0, MAX_PER_DAY).map((item) => (
                          <li key={item.id} className="min-w-0">
                            <Chip item={item} />
                          </li>
                        ))}
                        {items.length > MAX_PER_DAY && (
                          <li>
                            <Link href={agendaHref(day)} className="px-1.5 text-[11.5px] font-semibold text-link hover:underline">
                              +{items.length - MAX_PER_DAY} more
                            </Link>
                          </li>
                        )}
                      </ul>
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Agenda({ days, byDay, today }: { days: string[]; byDay: Map<string, CalendarItem[]>; today: string }) {
  const withItems = days.filter((d) => (byDay.get(d)?.length ?? 0) > 0);
  if (withItems.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-card shadow-card">
        <EmptyState icon={CalendarDays} title="Nothing this month">
          Meetings, task due dates, project dates and follow-ups appear here. Try another month or show more sources.
        </EmptyState>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {withItems.map((day) => (
        <section key={day} id={`d-${day}`} aria-labelledby={`h-${day}`} className="scroll-mt-20 overflow-hidden rounded-lg border border-border bg-card shadow-card">
          <h2 id={`h-${day}`} className="flex items-center gap-2 border-b border-border bg-muted px-4 py-2 text-sm font-bold">
            {longDay(day)}
            {day === today && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">Today</span>}
          </h2>
          <ul className="divide-y divide-border">
            {byDay.get(day)!.map((item) => {
              const s = SOURCE_STYLE[item.source];
              return (
                <li key={item.id}>
                  <ItemLink item={item} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted sm:flex-nowrap">
                    <span className="tabular shrink-0 text-[13px] text-muted-foreground sm:w-36">{item.time ?? "All day"}</span>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11.5px] font-semibold ${s.chip}`}>
                      <s.icon aria-hidden className="size-3.5" />
                      {item.kindLabel}
                    </span>
                    <span className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
                      <span className="block truncate text-sm font-semibold">
                        {item.title}
                        {item.isPrivate && <Lock aria-label="Private" className="ml-1 inline size-3.5 text-muted-foreground" />}
                        {item.external && <ExternalLink aria-hidden className="ml-1 inline size-3.5 text-muted-foreground" />}
                      </span>
                      {item.subtitle && <span className="block truncate text-xs text-muted-foreground">{item.subtitle}</span>}
                    </span>
                  </ItemLink>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
