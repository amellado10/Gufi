import "server-only";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/roles";
import type { Workspace } from "@/lib/auth";
import { addDays, dayIn, formatTime, zonedTimeToUtc } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { OPEN_PROJECT_STATUSES } from "@/features/projects/status";
import { decryptSecret } from "@/integrations/google/crypto";
import { accessTokenFrom, googleConfigured, GoogleReconnectNeeded } from "@/integrations/google/oauth";
import { listGoogleEvents, normalizeGoogleEvent } from "@/integrations/google/calendar";
import type { CalendarItem, CalendarSource } from "./model";
import { readTeamCalendars } from "./team";
import { getInvite, GoogleInviteError, type InviteState } from "@/integrations/google/invites";

// Everything is read with the signed-in person's own session: RLS decides what they see, and the
// role checks below only skip queries their role could never use.

type Range = { from: string; to: string }; // calendar days, inclusive, in the org time zone

const name = (x: unknown) => (x as { name?: string } | null)?.name ?? null;

// When a timed or all-day meeting ends: the last calendar day it touches.
function lastDay(startsAt: string, endsAt: string, timeZone: string) {
  const last = new Date(Math.max(Date.parse(startsAt), Date.parse(endsAt) - 60_000)).toISOString();
  return dayIn(last, timeZone);
}

export function availableSources(ws: Workspace): CalendarSource[] {
  const sources: CalendarSource[] = ["meeting", "google", "team", "task", "project"];
  if (can(ws.role, "pipeline:read")) sources.push("deal", "proposal");
  if (can(ws.role, "finance:read")) sources.push("payment");
  return sources;
}

export async function loadCalendarItems(ws: Workspace, range: Range, sources: CalendarSource[]): Promise<CalendarItem[]> {
  const supabase = await createClient();
  const org = ws.organization.id;
  const tz = ws.organization.timezone;
  const me = ws.user.id;
  const want = (s: CalendarSource) => sources.includes(s);
  const fromUtc = zonedTimeToUtc(range.from, tz);
  const toUtc = zonedTimeToUtc(addDays(range.to, 1), tz);
  const between = (col: string) => `and(${col}.gte.${range.from},${col}.lte.${range.to})`;

  const [meetings, tasks, projects, deals, proposals, payments] = await Promise.all([
    want("meeting")
      ? supabase
          .from("events")
          .select("id, title, starts_at, ends_at, all_day, location, is_private, created_by, google_event_id, client:clients(name), project:projects(name)")
          .eq("organization_id", org)
          .lt("starts_at", toUtc)
          .gte("ends_at", fromUtc)
          .order("starts_at")
          .limit(1000)
      : null,
    want("task")
      ? supabase
          .from("tasks")
          .select("id, title, due_date, created_by, project:projects(name)")
          .eq("organization_id", org)
          .neq("status", "done")
          .gte("due_date", range.from)
          .lte("due_date", range.to)
          .limit(1000)
      : null,
    want("project")
      ? supabase
          .from("projects")
          .select("id, name, start_date, due_date, owner_id, client:clients(name)")
          .eq("organization_id", org)
          .in("status", OPEN_PROJECT_STATUSES)
          .or(`${between("start_date")},${between("due_date")}`)
          .limit(500)
      : null,
    want("deal") && can(ws.role, "pipeline:read")
      ? supabase
          .from("opportunities")
          .select("id, title, owner_id, next_follow_up_on, expected_close_on, client:clients(name)")
          .eq("organization_id", org)
          .is("closed_on", null)
          .or(`${between("next_follow_up_on")},${between("expected_close_on")}`)
          .limit(500)
      : null,
    want("proposal") && can(ws.role, "pipeline:read")
      ? supabase
          .from("proposal_versions")
          .select("id, valid_until, proposal:proposals(id, number, title, created_by, client:clients(name))")
          .eq("organization_id", org)
          .in("status", ["sent", "viewed"])
          .gte("valid_until", range.from)
          .lte("valid_until", range.to)
          .limit(500)
      : null,
    want("payment") && can(ws.role, "finance:read")
      ? supabase
          .from("project_finances")
          .select("project_id, payment_due_date, outstanding_cents, currency, project:projects(name, owner_id, client:clients(name))")
          .eq("organization_id", org)
          .gt("outstanding_cents", 0)
          .gte("payment_due_date", range.from)
          .lte("payment_due_date", range.to)
          .limit(500)
      : null,
  ]);
  const invoiceDue =
    want("payment") && can(ws.role, "invoices:manage")
      ? await supabase
          .from("invoices")
          .select("id, number, due_date, total_cents, paid_cents, currency, client:clients(name)")
          .eq("organization_id", org)
          .eq("status", "issued")
          .gte("due_date", range.from)
          .lte("due_date", range.to)
          .limit(500)
      : null;
  for (const r of [meetings, tasks, projects, deals, proposals, payments, invoiceDue]) {
    if (r?.error) throw new Error(`Could not load the calendar: ${r.error.message}`);
  }

  const meetingIds = (meetings?.data ?? []).map((m) => m.id);
  const taskIds = (tasks?.data ?? []).map((t) => t.id);
  const [{ data: attendees }, { data: assigned }, { data: memberOf }] = await Promise.all([
    meetingIds.length ? supabase.from("event_attendees").select("event_id").eq("user_id", me).in("event_id", meetingIds) : { data: [] },
    taskIds.length ? supabase.from("task_assignees").select("task_id").eq("user_id", me).in("task_id", taskIds) : { data: [] },
    projects?.data?.length ? supabase.from("project_members").select("project_id").eq("user_id", me) : { data: [] },
  ]);
  const invited = new Set((attendees ?? []).map((a) => a.event_id));
  const myTasks = new Set((assigned ?? []).map((a) => a.task_id));
  const myProjects = new Set((memberOf ?? []).map((m) => m.project_id));

  const items: CalendarItem[] = [];

  for (const m of meetings?.data ?? []) {
    const context = name(m.client) ?? name(m.project);
    items.push({
      id: `meeting:${m.id}`,
      source: "meeting",
      kindLabel: `${m.is_private ? "Private meeting" : "Meeting"}${m.google_event_id ? " · invite sent" : ""}`,
      title: m.title,
      subtitle: [context, m.location].filter(Boolean).join(" · ") || null,
      day: dayIn(m.starts_at, tz),
      endDay: lastDay(m.starts_at, m.ends_at, tz),
      startsAt: m.all_day ? null : m.starts_at,
      time: m.all_day ? null : `${formatTime(m.starts_at, tz)} – ${formatTime(m.ends_at, tz)}`,
      href: `/calendar/events/${m.id}`,
      mine: m.created_by === me || invited.has(m.id),
      isPrivate: m.is_private,
    });
  }

  for (const t of tasks?.data ?? []) {
    if (!t.due_date) continue;
    items.push({
      id: `task:${t.id}`,
      source: "task",
      kindLabel: "Task due",
      title: t.title,
      subtitle: name(t.project),
      day: t.due_date,
      href: `/tasks/${t.id}`,
      mine: myTasks.has(t.id) || t.created_by === me,
    });
  }

  for (const p of projects?.data ?? []) {
    const mine = p.owner_id === me || myProjects.has(p.id);
    const inRange = (d: string | null): d is string => Boolean(d && d >= range.from && d <= range.to);
    if (inRange(p.start_date)) {
      items.push({ id: `project-start:${p.id}`, source: "project", kindLabel: "Project starts", title: p.name, subtitle: name(p.client), day: p.start_date, href: `/projects/${p.id}`, mine });
    }
    if (inRange(p.due_date)) {
      items.push({ id: `project-due:${p.id}`, source: "project", kindLabel: "Project due", title: p.name, subtitle: name(p.client), day: p.due_date, href: `/projects/${p.id}`, mine });
    }
  }

  for (const d of deals?.data ?? []) {
    const mine = d.owner_id === me;
    if (d.next_follow_up_on && d.next_follow_up_on >= range.from && d.next_follow_up_on <= range.to) {
      items.push({ id: `deal-follow:${d.id}`, source: "deal", kindLabel: "Follow up", title: d.title, subtitle: name(d.client), day: d.next_follow_up_on, href: `/pipeline/${d.id}`, mine });
    }
    if (d.expected_close_on && d.expected_close_on >= range.from && d.expected_close_on <= range.to) {
      items.push({ id: `deal-close:${d.id}`, source: "deal", kindLabel: "Expected close", title: d.title, subtitle: name(d.client), day: d.expected_close_on, href: `/pipeline/${d.id}`, mine });
    }
  }

  for (const v of (proposals?.data ?? []) as unknown as { id: string; valid_until: string | null; proposal: { id: string; number: number; title: string; created_by: string | null; client: { name: string } | null } | null }[]) {
    if (!v.valid_until || !v.proposal) continue;
    items.push({
      id: `proposal:${v.id}`,
      source: "proposal",
      kindLabel: "Proposal expires",
      title: `#${v.proposal.number} ${v.proposal.title}`,
      subtitle: v.proposal.client?.name ?? null,
      day: v.valid_until,
      href: `/proposals/${v.proposal.id}`,
      mine: v.proposal.created_by === me,
    });
  }

  for (const f of (payments?.data ?? []) as unknown as { project_id: string; payment_due_date: string | null; outstanding_cents: number; currency: string; project: { name: string; owner_id: string | null; client: { name: string } | null } | null }[]) {
    if (!f.payment_due_date) continue;
    items.push({
      id: `payment:${f.project_id}`,
      source: "payment",
      kindLabel: "Payment due",
      title: f.project?.name ?? "Project",
      subtitle: [f.project?.client?.name, `${formatMoney({ cents: f.outstanding_cents, currency: f.currency })} outstanding`].filter(Boolean).join(" · "),
      day: f.payment_due_date,
      href: `/projects/${f.project_id}`,
      mine: f.project?.owner_id === me,
    });
  }

  for (const inv of (invoiceDue?.data ?? []) as unknown as { id: string; number: number; due_date: string; total_cents: number; paid_cents: number; currency: string; client: { name: string } | null }[]) {
    const balance = inv.total_cents - inv.paid_cents;
    if (balance <= 0) continue;
    items.push({
      id: `invoice:${inv.id}`,
      source: "payment",
      kindLabel: "Invoice due",
      title: `INV-${String(inv.number).padStart(4, "0")}`,
      subtitle: [inv.client?.name, `${formatMoney({ cents: balance, currency: inv.currency })} due`].filter(Boolean).join(" · "),
      day: inv.due_date,
      href: `/invoices/${inv.id}`,
      mine: false,
    });
  }

  return items;
}

export type GoogleCalendarState =
  | { state: "not_configured" }
  | { state: "disconnected" }
  | { state: "needs_reconnect"; email: string | null }
  | { state: "error"; email: string | null; message: string; at: string }
  | { state: "connected"; email: string | null; items: CalendarItem[]; at: string; canWrite: boolean };

// The person's own Google events for the range, read live (never stored).
export async function loadGoogleCalendar(ws: Workspace, range: Range, fetchEvents: boolean): Promise<GoogleCalendarState> {
  const supabase = await createClient();
  const { data: connection } = await supabase.from("calendar_connections").select("google_email, status, can_write").eq("user_id", ws.user.id).maybeSingle();
  if (!googleConfigured()) return { state: "not_configured" };
  if (!connection) return { state: "disconnected" };
  const email = connection.google_email || null;
  if (connection.status === "needs_reconnect") return { state: "needs_reconnect", email };
  const at = new Date().toISOString();
  const canWrite = connection.can_write;
  if (!fetchEvents) return { state: "connected", email, items: [], at, canWrite };

  const tz = ws.organization.timezone;
  try {
    const { data: ciphertext } = await supabase.rpc("calendar_token");
    if (!ciphertext) return { state: "disconnected" };
    const accessToken = await accessTokenFrom(decryptSecret(ciphertext));
    const events = await listGoogleEvents(accessToken, {
      timeMin: zonedTimeToUtc(range.from, tz),
      timeMax: zonedTimeToUtc(addDays(range.to, 1), tz),
      timeZone: tz,
    });
    await supabase.rpc("set_calendar_status", { p_status: "connected" });
    return { state: "connected", email, items: events.map((e) => normalizeGoogleEvent(e, tz)).filter((x): x is CalendarItem => x !== null), at, canWrite };
  } catch (e) {
    if (e instanceof GoogleReconnectNeeded) {
      await supabase.rpc("set_calendar_status", { p_status: "needs_reconnect", p_error: "Google asked to connect again." });
      return { state: "needs_reconnect", email };
    }
    const message = e instanceof Error ? e.message : "Unknown error.";
    await supabase.rpc("set_calendar_status", { p_status: "connected", p_error: message });
    return { state: "error", email, message, at };
  }
}

export async function getEvent(organizationId: string, id: string) {
  const supabase = await createClient();
  const { data: event, error } = await supabase
    .from("events")
    .select("*, client:clients(id, name), project:projects(id, name)")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the meeting: ${error.message}`);
  if (!event) return null;
  const { data: attendees } = await supabase.from("event_attendees").select("user_id").eq("event_id", id);
  return {
    event: event as typeof event & { client: { id: string; name: string } | null; project: { id: string; name: string } | null },
    attendees: (attendees ?? []).map((a) => a.user_id),
  };
}

// Choices for the meeting form, read through RLS (people only see clients/projects they may see).
export async function eventFormOptions(organizationId: string) {
  const supabase = await createClient();
  const [{ data: clients }, { data: projects }] = await Promise.all([
    supabase.from("clients").select("id, name").eq("organization_id", organizationId).order("name").limit(1000),
    supabase.from("projects").select("id, name, client:clients(name)").eq("organization_id", organizationId).in("status", OPEN_PROJECT_STATUSES).order("name").limit(1000),
  ]);
  return {
    clients: (clients ?? []).map((c) => ({ value: c.id, label: c.name })),
    projects: (projects ?? []).map((p) => ({ value: p.id, label: name(p.client) ? `${p.name} · ${name(p.client)}` : p.name })),
  };
}

// Team calendars (any member): read live through the adding admin's connection, never stored.
export async function loadTeamCalendars(ws: Workspace, range: Range, fetchEvents: boolean) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("team_calendar_sources", { p_org: ws.organization.id });
  if (error) throw new Error(`Could not load team calendars: ${error.message}`);
  const sources = data ?? [];
  const tz = ws.organization.timezone;
  if (!googleConfigured() || !fetchEvents) {
    return { items: [] as CalendarItem[], statuses: sources.map((s) => ({ id: s.id, calendarId: s.calendar_id, label: s.label, state: googleConfigured() ? ("ok" as const) : ("error" as const), events: 0 })), loaded: false };
  }
  const timeMin = zonedTimeToUtc(range.from, tz);
  const timeMax = zonedTimeToUtc(addDays(range.to, 1), tz);
  const result = await readTeamCalendars(sources, {
    accessToken: (ciphertext) => accessTokenFrom(decryptSecret(ciphertext)),
    listEvents: (token, calendarId) => listGoogleEvents(token, { timeMin, timeMax, timeZone: tz }, calendarId),
    timeZone: tz,
    viewerEmail: ws.user.email,
  });
  return { ...result, loaded: true };
}

// Everything the "Send invite" card needs for one meeting, read through RLS.
export async function getInviteContext(ws: Workspace, event: { id: string; client_id: string | null; google_event_id: string | null; google_owner_id: string | null }) {
  const supabase = await createClient();
  const [{ data: guests }, { data: contacts }, { data: connection }] = await Promise.all([
    supabase.from("event_guests").select("email, name, contact_id").eq("event_id", event.id).order("email"),
    event.client_id
      ? supabase.from("contacts").select("id, full_name, email, title").eq("organization_id", ws.organization.id).eq("client_id", event.client_id).not("email", "is", null).order("is_primary", { ascending: false }).order("full_name")
      : Promise.resolve({ data: [] as { id: string; full_name: string; email: string | null; title: string | null }[] }),
    supabase.from("calendar_connections").select("status, google_email, can_write").eq("user_id", ws.user.id).maybeSingle(),
  ]);

  // Live guest responses, only for the person whose calendar holds the invite.
  let live: InviteState | null = null;
  let liveError: string | null = null;
  if (event.google_event_id && event.google_owner_id === ws.user.id && connection?.status === "connected" && googleConfigured()) {
    try {
      const { data: ciphertext } = await supabase.rpc("calendar_token");
      if (ciphertext) live = await getInvite(await accessTokenFrom(decryptSecret(ciphertext)), event.google_event_id);
    } catch (e) {
      liveError = e instanceof GoogleInviteError ? e.message : "Couldn't load guest responses from Google right now.";
    }
  }
  return {
    guests: guests ?? [],
    contacts: (contacts ?? []).filter((c): c is typeof c & { email: string } => Boolean(c.email)),
    connection: connection ? { status: connection.status, email: connection.google_email, canWrite: connection.can_write } : null,
    googleReady: googleConfigured(),
    live,
    liveError,
  };
}

export type NewInviteOptions = {
  state: "ready" | "not_configured" | "connect" | "reconnect";
  senderEmail: string | null;
  contactsByClient: Record<string, { id: string; full_name: string; email: string }[]>;
};

// For the new-meeting form: can this person send a Google invite, and to which client contacts.
export async function newInviteOptions(ws: Workspace): Promise<NewInviteOptions> {
  const supabase = await createClient();
  const [{ data: connection }, { data: contacts }] = await Promise.all([
    supabase.from("calendar_connections").select("status, google_email, can_write").eq("user_id", ws.user.id).maybeSingle(),
    supabase.from("contacts").select("id, client_id, full_name, email").eq("organization_id", ws.organization.id).not("email", "is", null).order("is_primary", { ascending: false }).order("full_name").limit(3000),
  ]);
  const contactsByClient: NewInviteOptions["contactsByClient"] = {};
  for (const c of contacts ?? []) {
    if (!c.email) continue;
    (contactsByClient[c.client_id] ??= []).push({ id: c.id, full_name: c.full_name, email: c.email });
  }
  const state: NewInviteOptions["state"] = !googleConfigured()
    ? "not_configured"
    : !connection
      ? "connect"
      : connection.status !== "connected" || !connection.can_write
        ? "reconnect"
        : "ready";
  return { state, senderEmail: connection?.google_email ?? null, contactsByClient };
}
