import { afterEach, describe, expect, it, vi } from "vitest";
import { dayIn, utcToZonedInput, zonedTimeToUtc } from "@/lib/format";
import { applyFilters, calendarQuery, groupByDay, monthGrid, parseFilters, parseMonth, shiftMonth, type CalendarItem } from "@/features/calendar/model";
import { eventFields, eventRow } from "@/features/calendar/schema";
import { decryptSecret, encryptSecret } from "@/integrations/google/crypto";
import { normalizeGoogleEvent } from "@/integrations/google/calendar";
import { accessTokenFrom, checkCallback, emailFromIdToken, GoogleReconnectNeeded, newOAuthAttempt } from "@/integrations/google/oauth";

const PANAMA = "America/Panama";

describe("time zones", () => {
  it("converts Panama wall-clock times to UTC and back", () => {
    expect(zonedTimeToUtc("2026-12-02T10:30", PANAMA)).toBe("2026-12-02T15:30:00.000Z");
    expect(zonedTimeToUtc("2026-12-02", PANAMA)).toBe("2026-12-02T05:00:00.000Z");
    expect(utcToZonedInput("2026-12-02T15:30:00.000Z", PANAMA)).toBe("2026-12-02T10:30");
    expect(dayIn("2026-12-03T03:00:00.000Z", PANAMA)).toBe("2026-12-02");
  });

  it("handles daylight saving in zones that have it", () => {
    expect(zonedTimeToUtc("2026-07-01T09:00", "America/New_York")).toBe("2026-07-01T13:00:00.000Z");
    expect(zonedTimeToUtc("2026-01-15T09:00", "America/New_York")).toBe("2026-01-15T14:00:00.000Z");
    expect(zonedTimeToUtc("2026-07-01T09:00", "Europe/Madrid")).toBe("2026-07-01T07:00:00.000Z");
  });

  it("rejects malformed input", () => {
    expect(() => zonedTimeToUtc("tomorrow", PANAMA)).toThrow();
  });
});

describe("month grid and filters", () => {
  it("covers the month in Sunday-to-Saturday weeks", () => {
    const weeks = monthGrid("2026-12");
    expect(weeks[0][0]).toBe("2026-11-29"); // Dec 1, 2026 is a Tuesday
    expect(weeks.at(-1)![6]).toBe("2027-01-02");
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(monthGrid("2026-02")).toHaveLength(4); // Feb 2026 starts on a Sunday
  });

  it("parses and shifts months safely", () => {
    expect(parseMonth("2026-13", "2026-11-29")).toBe("2026-11");
    expect(parseMonth("<script>", "2026-11-29")).toBe("2026-11");
    expect(parseMonth("2027-03", "2026-11-29")).toBe("2027-03");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("keeps only known sources and builds stable URLs", () => {
    expect(parseFilters({ show: "task,evil,meeting,task", mine: "1", view: "agenda" })).toEqual({ view: "agenda", show: ["task", "meeting"], mine: true });
    expect(parseFilters({ show: "nope" }).show).toBeNull();
    expect(calendarQuery({ month: "2026-12", view: null, show: ["task"], mine: true })).toBe("?month=2026-12&show=task&mine=1");
  });

  const item = (over: Partial<CalendarItem>): CalendarItem => ({ id: Math.random().toString(), source: "task", kindLabel: "Task due", title: "x", day: "2026-12-02", mine: false, ...over });

  it("places multi-day items on every day and sorts whole-day items first", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const byDay = groupByDay(
      [
        item({ title: "Offsite", source: "meeting", day: "2026-11-30", endDay: "2026-12-02" }),
        item({ title: "Call", source: "meeting", startsAt: "2026-12-02T15:00:00Z" }),
        item({ title: "Due" }),
      ],
      days,
    );
    expect(byDay.get("2026-12-01")!.map((i) => i.title)).toEqual(["Offsite"]);
    expect(byDay.get("2026-12-02")!.map((i) => i.title)).toEqual(["Due", "Offsite", "Call"]);
    expect(byDay.get("2026-12-03")).toEqual([]);
  });

  it("filters by source and by 'only mine'", () => {
    const items = [item({ source: "task", mine: true }), item({ source: "deal" }), item({ source: "meeting", mine: true })];
    expect(applyFilters(items, { view: null, show: ["task", "deal"], mine: false })).toHaveLength(2);
    expect(applyFilters(items, { view: null, show: null, mine: true })).toHaveLength(2);
  });
});

describe("meeting form", () => {
  it("turns a timed meeting into UTC moments", () => {
    const v = eventFields.parse({ title: " Kickoff ", date: "2026-12-02", start_time: "10:00", end_time: "11:30" });
    expect(eventRow(v, PANAMA)).toMatchObject({ title: "Kickoff", all_day: false, starts_at: "2026-12-02T15:00:00.000Z", ends_at: "2026-12-02T16:30:00.000Z", is_private: false });
  });

  it("stores all-day meetings from midnight to the midnight after the last day", () => {
    const v = eventFields.parse({ title: "Offsite", date: "2026-12-02", all_day: "on", end_date: "2026-12-03", is_private: "on" });
    expect(eventRow(v, PANAMA)).toMatchObject({ all_day: true, is_private: true, starts_at: "2026-12-02T05:00:00.000Z", ends_at: "2026-12-04T05:00:00.000Z" });
  });

  it("explains what's wrong", () => {
    const r = eventFields.safeParse({ title: "", date: "2026-12-02", start_time: "11:00", end_time: "10:00", meeting_url: "javascript:alert(1)" });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["title", "end_time", "meeting_url"]));
    expect(eventFields.safeParse({ title: "x", date: "2026-12-02", all_day: "on", end_date: "2026-12-01" }).success).toBe(false);
  });
});

describe("token encryption", () => {
  const key = Buffer.alloc(32, 7).toString("base64");

  it("round-trips and never stores the plain token", () => {
    const sealed = encryptSecret("1//refresh-token", key);
    expect(sealed).not.toContain("refresh-token");
    expect(sealed).not.toBe(encryptSecret("1//refresh-token", key)); // random IV
    expect(decryptSecret(sealed, key)).toBe("1//refresh-token");
  });

  it("rejects tampering, the wrong key and a missing key", () => {
    const sealed = encryptSecret("secret", key);
    const parts = sealed.split(".");
    parts[3] = Buffer.from("other").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
    expect(() => decryptSecret(sealed, Buffer.alloc(32, 8).toString("base64"))).toThrow();
    expect(() => encryptSecret("x", undefined)).toThrow(/GOOGLE_TOKEN_KEY/);
  });
});

describe("Google events", () => {
  it("normalizes timed and all-day events in the org time zone", () => {
    const timed = normalizeGoogleEvent(
      { id: "a", summary: "Standup", start: { dateTime: "2026-12-02T09:00:00-05:00" }, end: { dateTime: "2026-12-02T09:15:00-05:00" }, htmlLink: "https://www.google.com/calendar/event?eid=a" },
      PANAMA,
    )!;
    expect(timed).toMatchObject({ source: "google", day: "2026-12-02", endDay: "2026-12-02", time: "9:00 AM – 9:15 AM", mine: true, external: true });
    const allDay = normalizeGoogleEvent({ id: "b", start: { date: "2026-12-24" }, end: { date: "2026-12-26" } }, PANAMA)!;
    expect(allDay).toMatchObject({ title: "(No title)", day: "2026-12-24", endDay: "2026-12-25", startsAt: null });
  });

  it("skips cancelled and declined events and unsafe links", () => {
    expect(normalizeGoogleEvent({ id: "c", status: "cancelled", start: { date: "2026-12-01" } }, PANAMA)).toBeNull();
    expect(normalizeGoogleEvent({ id: "d", start: { date: "2026-12-01" }, attendees: [{ self: true, responseStatus: "declined" }] }, PANAMA)).toBeNull();
    expect(normalizeGoogleEvent({ id: "e", start: { date: "2026-12-01" }, htmlLink: "javascript:alert(1)" }, PANAMA)!.href).toBeNull();
  });

  it("an event ending at midnight stays on its own day", () => {
    const e = normalizeGoogleEvent({ id: "f", start: { dateTime: "2026-12-02T22:00:00-05:00" }, end: { dateTime: "2026-12-03T00:00:00-05:00" } }, PANAMA)!;
    expect(e.endDay).toBe("2026-12-02");
  });
});

describe("Google sign-in", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("accepts only the matching state for the same person", () => {
    const attempt = newOAuthAttempt("user-1");
    const verifier = JSON.parse(attempt.cookie).verifier;
    expect(checkCallback(attempt.cookie, attempt.state, "user-1")).toBe(verifier);
    expect(checkCallback(attempt.cookie, "forged", "user-1")).toBeNull();
    expect(checkCallback(attempt.cookie, attempt.state, "user-2")).toBeNull();
    expect(checkCallback(undefined, attempt.state, "user-1")).toBeNull();
    expect(checkCallback("not json", attempt.state, "user-1")).toBeNull();
  });

  it("reads the email from Google's ID token", () => {
    const token = `x.${Buffer.from(JSON.stringify({ email: "adrian@gufi.io" })).toString("base64url")}.sig`;
    expect(emailFromIdToken(token)).toBe("adrian@gufi.io");
    expect(emailFromIdToken("garbage")).toBeNull();
  });

  it("asks to reconnect when Google rejects the refresh token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })));
    await expect(accessTokenFrom("old")).rejects.toBeInstanceOf(GoogleReconnectNeeded);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "server_error" }), { status: 500 })));
    await expect(accessTokenFrom("old")).rejects.not.toBeInstanceOf(GoogleReconnectNeeded);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ access_token: "ya29" }), { status: 200 })));
    await expect(accessTokenFrom("good")).resolves.toBe("ya29");
  });
});
