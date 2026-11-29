import { afterEach, describe, expect, it, vi } from "vitest";
import { checkCalendarAccess, eventsUrl, GoogleCalendarAccessError, normalizeGoogleEvent } from "@/integrations/google/calendar";
import { GoogleReconnectNeeded } from "@/integrations/google/oauth";
import { readTeamCalendars, type TeamSource } from "@/features/calendar/team";

const TZ = "America/Panama";
const src = (over: Partial<TeamSource>): TeamSource => ({
  id: Math.random().toString(),
  calendar_id: "daniel@gufi.io",
  label: "Daniel",
  connection_user_id: "adrian",
  connection_status: "connected",
  token_ciphertext: "cipher",
  ...over,
});
const timed = (id: string, extra = {}) => ({ id, summary: `Event ${id}`, start: { dateTime: "2026-12-02T09:00:00-05:00" }, end: { dateTime: "2026-12-02T10:00:00-05:00" }, ...extra });

describe("team calendar events", () => {
  it("are labelled with the person, never link out, and hide private events", () => {
    const team = { label: "Daniel", calendarId: "daniel@gufi.io" };
    expect(normalizeGoogleEvent(timed("a"), TZ, team)).toMatchObject({ source: "team", title: "Daniel · Event a", kindLabel: "Daniel", href: null, id: "team:daniel@gufi.io:a" });
    expect(normalizeGoogleEvent(timed("b", { visibility: "private" }), TZ, team)).toBeNull();
    expect(normalizeGoogleEvent(timed("c", { visibility: "confidential" }), TZ, team)).toBeNull();
    expect(normalizeGoogleEvent(timed("d", { summary: undefined }), TZ, team)!.title).toBe("Daniel · Busy");
    // personal events keep their private ones (only the owner sees them)
    expect(normalizeGoogleEvent(timed("e", { visibility: "private" }), TZ)).not.toBeNull();
  });

  it("encodes calendar ids in the URL", () => {
    expect(eventsUrl("team@group.calendar.google.com")).toBe("https://www.googleapis.com/calendar/v3/calendars/team%40group.calendar.google.com/events");
    expect(eventsUrl("../x")).not.toContain("/../");
  });
});

describe("reading team calendars", () => {
  const deps = (over = {}) => ({
    accessToken: vi.fn(async () => "token"),
    listEvents: vi.fn(async (_t: string, cal: string) => (cal === "camila@gufi.io" ? [timed("c1"), timed("c2", { visibility: "private" })] : [timed("d1")])),
    timeZone: TZ,
    viewerEmail: "Daniel@gufi.io",
    ...over,
  });

  it("refreshes one token per connection and reads every calendar", async () => {
    const d = deps();
    const r = await readTeamCalendars([src({}), src({ calendar_id: "camila@gufi.io", label: "Camila" })], d);
    expect(d.accessToken).toHaveBeenCalledTimes(1);
    expect(r.items.map((i) => i.title).sort()).toEqual(["Camila · Event c1", "Daniel · Event d1"]);
    expect(r.statuses).toMatchObject([
      { label: "Camila", state: "ok", events: 1 },
      { label: "Daniel", state: "ok", events: 1 },
    ]);
    // the viewer's own calendar counts as "mine"
    expect(r.items.find((i) => i.title.startsWith("Daniel"))!.mine).toBe(true);
  });

  it("one calendar without access doesn't hide the others", async () => {
    const d = deps({
      listEvents: vi.fn(async (_t: string, cal: string) => {
        if (cal === "camila@gufi.io") throw new GoogleCalendarAccessError(403);
        return [timed("d1")];
      }),
    });
    const r = await readTeamCalendars([src({}), src({ calendar_id: "camila@gufi.io", label: "Camila" })], d);
    expect(r.items).toHaveLength(1);
    expect(r.statuses.find((s) => s.label === "Camila")!.state).toBe("no_access");
  });

  it("reports connections that need reconnecting", async () => {
    const d = deps({ accessToken: vi.fn(async () => Promise.reject(new GoogleReconnectNeeded("x"))) });
    const r = await readTeamCalendars([src({})], d);
    expect(r.statuses[0].state).toBe("reconnect");
    const r2 = await readTeamCalendars([src({ connection_status: "needs_reconnect" })], deps());
    expect(r2.statuses[0].state).toBe("reconnect");
  });
});

describe("checking access", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("maps Google's answers", async () => {
    for (const [status, want] of [[200, "ok"], [403, "forbidden"], [404, "not_found"]] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status })));
      await expect(checkCalendarAccess("t", "daniel@gufi.io")).resolves.toBe(want);
    }
  });
});
