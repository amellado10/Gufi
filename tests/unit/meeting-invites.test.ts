import { afterEach, describe, expect, it, vi } from "vitest";
import { buildGoogleEvent, cancelInvite, createInvite, googleEventId, GoogleInviteError, updateInvite } from "@/integrations/google/invites";
import { parseEmails } from "@/features/calendar/schema";

const TZ = "America/Panama";
const meeting = {
  id: "3f2a9c1e-8b7d-4e6f-a5c4-b3d2e1f0a9b8",
  title: "Kickoff",
  starts_at: "2026-12-02T15:00:00.000Z",
  ends_at: "2026-12-02T16:00:00.000Z",
  all_day: false,
  location: "Güfi office",
  meeting_url: "https://zoom.us/j/1",
};

describe("building the Google event", () => {
  it("uses the org time zone, fixed id, Meet and the guest message only", () => {
    const body = buildGoogleEvent(meeting, [{ email: "Ana@Client.com", name: "Ana" }, { email: "ana@client.com" }, { email: "adrian@gufi.io" }], TZ, {
      meet: true,
      message: "  See you there  ",
      organizerEmail: "adrian@gufi.io",
    });
    expect(body.id).toBe("3f2a9c1e8b7d4e6fa5c4b3d2e1f0a9b8");
    expect(body.id).toMatch(/^[a-v0-9]{5,}$/);
    expect(body.start).toEqual({ dateTime: "2026-12-02T15:00:00.000Z", timeZone: TZ });
    expect(body.attendees).toEqual([{ email: "ana@client.com", displayName: "Ana" }]); // de-duplicated, organizer left out
    expect(body.description).toBe("See you there"); // Meet replaces the other video link
    expect(body.conferenceData?.createRequest.requestId).toBe(meeting.id);
    expect(JSON.stringify(body)).not.toContain("notes");
  });

  it("all-day meetings use dates with Google's exclusive end; no Meet → keeps the video link", () => {
    const body = buildGoogleEvent({ ...meeting, all_day: true, starts_at: "2026-12-02T05:00:00.000Z", ends_at: "2026-12-04T05:00:00.000Z" }, [], TZ, { meet: false });
    expect(body.start).toEqual({ date: "2026-12-02" });
    expect(body.end).toEqual({ date: "2026-12-04" });
    expect(body.description).toBe("Video call: https://zoom.us/j/1");
    expect("conferenceData" in body).toBe(false);
  });

  it("the fixed id comes from the meeting id", () => {
    expect(googleEventId("AAAA-bbbb")).toBe("aaaabbbb");
  });
});

describe("guest emails", () => {
  it("splits, lower-cases, de-duplicates and reports bad ones", () => {
    expect(parseEmails("Ana@Client.com, cfo@client.com; <ops@client.com>\nana@client.com nope")).toEqual({
      emails: ["ana@client.com", "cfo@client.com", "ops@client.com"],
      invalid: ["nope"],
    });
    expect(parseEmails("")).toEqual({ emails: [], invalid: [] });
  });
});

describe("talking to Google", () => {
  afterEach(() => vi.unstubAllGlobals());
  const body = buildGoogleEvent(meeting, [{ email: "ana@client.com" }], TZ, { meet: true });

  it("sends with notifications and Meet, and returns the Meet link", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: body.id, hangoutLink: "https://meet.google.com/abc-defg-hij", attendees: [{ email: "ana@client.com", responseStatus: "needsAction" }] })));
    vi.stubGlobal("fetch", fetchMock);
    const r = await createInvite("t", body);
    expect(r.meetLink).toBe("https://meet.google.com/abc-defg-hij");
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain("sendUpdates=all");
    expect(url).toContain("conferenceDataVersion=1");
  });

  it("a repeated send (409) reads the existing event instead of creating another", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: body.id, attendees: [] })));
    vi.stubGlobal("fetch", fetchMock);
    expect((await createInvite("t", body)).id).toBe(body.id);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[1] as unknown[])[1]).toMatchObject({ method: "GET" });
  });

  it("maps permission, reconnect and deleted-in-Google errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "Request had insufficient authentication scopes." } }), { status: 403 })));
    await expect(createInvite("t", body)).rejects.toMatchObject({ kind: "permission" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(updateInvite("t", body.id, { summary: "x" }, true)).rejects.toMatchObject({ kind: "reconnect" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
    await expect(updateInvite("t", body.id, { summary: "x" }, true)).rejects.toBeInstanceOf(GoogleInviteError);
    // cancelling something already gone is fine
    await expect(cancelInvite("t", body.id)).resolves.toBeUndefined();
  });

  it("updates without notifying when asked", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: body.id })));
    vi.stubGlobal("fetch", fetchMock);
    await updateInvite("t", body.id, { summary: "New" }, false);
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain("sendUpdates=none");
    expect(JSON.parse(String(((fetchMock.mock.calls[0] as unknown[])[1] as { body: string }).body))).toEqual({ summary: "New" });
  });
});
