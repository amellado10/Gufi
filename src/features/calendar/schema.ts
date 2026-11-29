import { z } from "zod";
import { optionalText, optionalUuid } from "@/features/clients/schema";
import { addDays, zonedTimeToUtc } from "@/lib/format";

// Meeting form → database row. Times are typed in the organization's time zone and stored in UTC.
// All-day meetings are stored from midnight of the first day to midnight after the last day.

const time = z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:30.");

const meetingUrl = z
  .string()
  .trim()
  .max(2000, "Keep the link under 2,000 characters.")
  .transform((v) => v || null)
  .pipe(z.url({ protocol: /^https?$/, message: "Use a full link, like https://meet.google.com/…" }).nullable())
  .optional()
  .transform((v) => v ?? null);

export const eventFields = z
  .object({
    title: z.string().trim().min(1, "Give the meeting a title.").max(200, "Keep the title under 200 characters."),
    date: z.iso.date("Choose a date."),
    all_day: z
      .string()
      .optional()
      .transform((v) => v === "on"),
    start_time: z.string().optional(),
    end_time: z.string().optional(),
    end_date: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || null)
      .pipe(z.iso.date("Use a valid date.").nullable()),
    location: optionalText(300),
    meeting_url: meetingUrl,
    notes: optionalText(10000),
    client_id: optionalUuid,
    project_id: optionalUuid,
    is_private: z
      .string()
      .optional()
      .transform((v) => v === "on"),
  })
  .superRefine((v, ctx) => {
    if (v.all_day) {
      if (v.end_date && v.end_date < v.date) ctx.addIssue({ code: "custom", path: ["end_date"], message: "The last day can't be before the first." });
      return;
    }
    const start = time.safeParse(v.start_time ?? "");
    const end = time.safeParse(v.end_time ?? "");
    if (!start.success) ctx.addIssue({ code: "custom", path: ["start_time"], message: "Choose a start time." });
    if (!end.success) ctx.addIssue({ code: "custom", path: ["end_time"], message: "Choose an end time." });
    if (start.success && end.success && end.data <= start.data) ctx.addIssue({ code: "custom", path: ["end_time"], message: "End after it starts." });
  });

export type EventFields = z.output<typeof eventFields>;

export function eventRow(v: EventFields, timeZone: string) {
  const { date, start_time, end_time, end_date, all_day, ...rest } = v;
  if (all_day) {
    return { ...rest, all_day, starts_at: zonedTimeToUtc(date, timeZone), ends_at: zonedTimeToUtc(addDays(end_date ?? date, 1), timeZone) };
  }
  return { ...rest, all_day, starts_at: zonedTimeToUtc(`${date}T${start_time}`, timeZone), ends_at: zonedTimeToUtc(`${date}T${end_time}`, timeZone) };
}

// "ana@client.com, CFO@client.com; x" → { emails: ["ana@client.com", "cfo@client.com"], invalid: ["x"] }
export function parseEmails(text: string | null | undefined): { emails: string[]; invalid: string[] } {
  const parts = (text ?? "").split(/[\s,;]+/).map((p) => p.trim().replace(/^<|>$/g, "").toLowerCase()).filter(Boolean);
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (p.length <= 320 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p)) {
      if (!emails.includes(p)) emails.push(p);
    } else invalid.push(p);
  }
  return { emails, invalid };
}

export const MAX_GUESTS = 50;
