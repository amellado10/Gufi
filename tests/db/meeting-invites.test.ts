// Meeting invites (migration 0013): guests follow the meeting's visibility, only the creator or
// an admin manages them, Google ids are all-or-none, and write access is recorded per connection.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "pm" | "team" | "outsider", string>;
let org: string, orgB: string, contact: string, meeting: string, privateMeeting: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);
const guest = (event: string, email: string, contactId: string | null = null) =>
  db.query(`insert into event_guests (organization_id, event_id, email, contact_id) values ($1, $2, $3, $4)`, [org, event, email, contactId]);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "pm", "team", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.pm, "project_manager"], [u.team, "team"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  const client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Sunglass Bros') returning id`, [org])).id;
  contact = (await one<{ id: string }>(`insert into contacts (organization_id, client_id, full_name, email) values ($1, $2, 'Ana', 'ana@client.com') returning id`, [org, client])).id;
  await as(db, u.pm, async () => {
    meeting = (await one<{ id: string }>(`insert into events (organization_id, title, starts_at, ends_at, client_id) values ($1, 'Kickoff', now(), now() + interval '1 hour', $2) returning id`, [org, client])).id;
    privateMeeting = (await one<{ id: string }>(`insert into events (organization_id, title, starts_at, ends_at, is_private) values ($1, 'Private', now(), now() + interval '1 hour', true) returning id`, [org])).id;
  });
});

describe("guests", () => {
  it("the meeting's creator adds guests (client contacts or any email)", async () => {
    await as(db, u.pm, async () => {
      await guest(meeting, "ana@client.com", contact);
      await guest(meeting, "cfo@client.com");
      await guest(privateMeeting, "secret@client.com");
    });
  });

  it("emails must be valid, lower-case and not repeated", async () => {
    await as(db, u.pm, async () => {
      await expect(guest(meeting, "Ana@Client.com")).rejects.toThrow(/check/);
      await expect(guest(meeting, "not-an-email")).rejects.toThrow(/check/);
      await expect(guest(meeting, "ana@client.com")).rejects.toThrow(/duplicate key/);
    });
  });

  it("only the creator or an admin manages guests", async () => {
    await as(db, u.team, async () => {
      await expect(guest(meeting, "x@client.com")).rejects.toThrow(/row-level security/);
      expect((await db.query(`delete from event_guests where event_id = $1 returning id`, [meeting])).rows).toHaveLength(0);
    });
    await as(db, u.admin, async () => {
      await guest(meeting, "ops@client.com");
      expect((await db.query(`delete from event_guests where email = 'ops@client.com' returning id`)).rows).toHaveLength(1);
    });
  });

  it("guests are visible like the meeting: private ones stay hidden, other workspaces see nothing", async () => {
    await as(db, u.team, async () => {
      expect(await count(`select * from event_guests where event_id = $1`, [meeting])).toBe(2);
      expect(await count(`select * from event_guests where event_id = $1`, [privateMeeting])).toBe(0);
    });
    await as(db, u.outsider, async () => expect(await count(`select * from event_guests`)).toBe(0));
  });

  it("a guest can't point at another workspace's contact", async () => {
    const otherClient = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Theirs') returning id`, [orgB])).id;
    const theirs = (await one<{ id: string }>(`insert into contacts (organization_id, client_id, full_name, email) values ($1, $2, 'Z', 'z@theirs.com') returning id`, [orgB, otherClient])).id;
    await as(db, u.pm, async () => {
      await expect(guest(meeting, "z@theirs.com", theirs)).rejects.toThrow(/foreign key/);
    });
  });

  it("deleting a contact keeps the guest", async () => {
    await db.query(`delete from contacts where id = $1`, [contact]);
    expect((await one<{ contact_id: string | null }>(`select contact_id from event_guests where email = 'ana@client.com'`)).contact_id).toBeNull();
  });
});

describe("Google event link", () => {
  it("stores the Google id and sending time together", async () => {
    await as(db, u.pm, async () => {
      await expect(db.query(`update events set google_event_id = 'abc123def' where id = $1`, [meeting])).rejects.toThrow(/events_invite_complete/);
      await expect(db.query(`update events set google_event_id = 'NOT-VALID', invite_sent_at = now() where id = $1`, [meeting])).rejects.toThrow(/check/);
      await db.query(`update events set google_event_id = $2, google_owner_id = $3, invite_sent_at = now() where id = $1`, [meeting, meeting.replace(/-/g, ""), u.pm]);
    });
  });

  it("connections record whether they may write", async () => {
    await as(db, u.pm, async () => {
      await db.query(`select save_calendar_connection('pm@gufi.io', 'c1')`);
      expect((await one<{ can_write: boolean }>(`select can_write from calendar_connections`)).can_write).toBe(false);
      await db.query(`select save_calendar_connection('pm@gufi.io', 'c2', true)`);
      expect((await one<{ can_write: boolean }>(`select can_write from calendar_connections`)).can_write).toBe(true);
      await expect(db.query(`update calendar_connections set can_write = false`)).rejects.toThrow(/permission denied/);
    });
  });
});
