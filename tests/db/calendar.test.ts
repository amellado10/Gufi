// Calendar (migration 0011): meeting visibility (team / private), who edits, attendees, and the
// per-person Google connection that nobody else can read.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "pm" | "designer" | "dev" | "outsider", string>;
let org: string, orgB: string, client: string, teamEvent: string, privateEvent: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);
const insertEvent = (title: string, priv = false) =>
  one<{ id: string }>(
    `insert into events (organization_id, title, starts_at, ends_at, is_private, client_id) values ($1, $2, '2026-12-02 15:00Z', '2026-12-02 16:00Z', $3, $4) returning id`,
    [org, title, priv, client],
  ).then((r) => r.id);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "pm", "designer", "dev", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.pm, "project_manager"], [u.designer, "team"], [u.dev, "team"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'C') returning id`, [org])).id;
});

describe("meetings", () => {
  it("any member adds a meeting; the whole team sees it; other workspaces don't", async () => {
    await as(db, u.designer, async () => {
      teamEvent = await insertEvent("Kickoff");
    });
    for (const k of ["admin", "pm", "dev"] as const) await as(db, u[k], async () => expect(await count(`select * from events`)).toBe(1));
    await as(db, u.outsider, async () => expect(await count(`select * from events where organization_id = $1`, [org])).toBe(0));
  });

  it("can't add a meeting to another workspace or on someone else's behalf", async () => {
    await as(db, u.outsider, async () => {
      await expect(db.query(`insert into events (organization_id, title, starts_at, ends_at) values ($1, 'x', now(), now())`, [org])).rejects.toThrow(/row-level security/);
    });
    await as(db, u.dev, async () => {
      await expect(
        db.query(`insert into events (organization_id, title, starts_at, ends_at, created_by) values ($1, 'x', now(), now(), $2)`, [org, u.pm]),
      ).rejects.toThrow(/row-level security/);
    });
  });

  it("a private meeting is visible to its creator, invitees and admins only", async () => {
    await as(db, u.pm, async () => {
      privateEvent = await insertEvent("1:1 salary talk", true);
      await db.query(`insert into event_attendees (organization_id, event_id, user_id) values ($1, $2, $3)`, [org, privateEvent, u.dev]);
    });
    await as(db, u.pm, async () => expect(await count(`select * from events where id = $1`, [privateEvent])).toBe(1));
    await as(db, u.dev, async () => expect(await count(`select * from events where id = $1`, [privateEvent])).toBe(1));
    await as(db, u.admin, async () => expect(await count(`select * from events where id = $1`, [privateEvent])).toBe(1));
    await as(db, u.designer, async () => {
      expect(await count(`select * from events where id = $1`, [privateEvent])).toBe(0);
      expect(await count(`select * from event_attendees where event_id = $1`, [privateEvent])).toBe(0);
    });
  });

  it("only the creator or an admin changes or deletes a meeting", async () => {
    await as(db, u.dev, async () => {
      const r = await db.query(`update events set title = 'Hijacked' where id = $1 returning id`, [teamEvent]);
      expect(r.rows).toHaveLength(0);
      const d = await db.query(`delete from events where id = $1 returning id`, [teamEvent]);
      expect(d.rows).toHaveLength(0);
      // invitees can't change a private meeting either
      expect((await db.query(`update events set title = 'x' where id = $1 returning id`, [privateEvent])).rows).toHaveLength(0);
    });
    await as(db, u.designer, async () => {
      expect((await db.query(`update events set title = 'Kickoff call' where id = $1 returning id`, [teamEvent])).rows).toHaveLength(1);
    });
    await as(db, u.admin, async () => {
      expect((await db.query(`update events set location = 'Office' where id = $1 returning id`, [teamEvent])).rows).toHaveLength(1);
    });
  });

  it("only the creator or an admin invites; attendees must be members", async () => {
    await as(db, u.dev, async () => {
      await expect(db.query(`insert into event_attendees (organization_id, event_id, user_id) values ($1, $2, $3)`, [org, teamEvent, u.dev])).rejects.toThrow(
        /row-level security/,
      );
    });
    await as(db, u.designer, async () => {
      await db.query(`insert into event_attendees (organization_id, event_id, user_id) values ($1, $2, $3)`, [org, teamEvent, u.pm]);
      await expect(
        db.query(`insert into event_attendees (organization_id, event_id, user_id) values ($1, $2, $3)`, [org, teamEvent, u.outsider]),
      ).rejects.toThrow(/foreign key/);
    });
  });

  it("validates times and links", async () => {
    await as(db, u.pm, async () => {
      await expect(db.query(`insert into events (organization_id, title, starts_at, ends_at) values ($1, 'x', '2026-12-02 16:00Z', '2026-12-02 15:00Z')`, [org])).rejects.toThrow(
        /check/,
      );
      await expect(
        db.query(`insert into events (organization_id, title, starts_at, ends_at, meeting_url) values ($1, 'x', now(), now(), 'javascript:alert(1)')`, [org]),
      ).rejects.toThrow(/check/);
    });
  });

  it("deleting the client keeps the meeting", async () => {
    await db.query(`delete from clients where id = $1`, [client]);
    expect((await one<{ client_id: string | null }>(`select client_id from events where id = $1`, [teamEvent])).client_id).toBeNull();
  });
});

describe("Google Calendar connection", () => {
  it("each person saves and reads only their own connection and token", async () => {
    await as(db, u.pm, async () => {
      await db.query(`select save_calendar_connection('pm@gufi.io', 'cipher-pm')`);
      expect((await one<{ t: string }>(`select calendar_token() as t`)).t).toBe("cipher-pm");
      expect(await count(`select * from calendar_connections`)).toBe(1);
    });
    await as(db, u.dev, async () => {
      expect((await one<{ t: string | null }>(`select calendar_token() as t`)).t).toBeNull();
      expect(await count(`select * from calendar_connections`)).toBe(0);
      await db.query(`select set_calendar_status('needs_reconnect', 'nope')`);
      await db.query(`select disconnect_calendar()`);
    });
    await as(db, u.pm, async () => {
      expect((await one<{ status: string }>(`select status from calendar_connections`)).status).toBe("connected");
      expect((await one<{ t: string }>(`select calendar_token() as t`)).t).toBe("cipher-pm");
    });
  });

  it("the token table is out of reach and connections can't be written directly", async () => {
    await as(db, u.admin, async () => {
      await expect(db.query(`select * from private.calendar_tokens`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`insert into calendar_connections (user_id) values ($1)`, [u.admin])).rejects.toThrow(/permission denied/);
      await expect(db.query(`update calendar_connections set status = 'connected'`)).rejects.toThrow(/permission denied/);
    });
  });

  it("anonymous visitors can't call the connection functions", async () => {
    await as(db, null, async () => {
      await expect(db.query(`select calendar_token()`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`select save_calendar_connection('x', 'y')`)).rejects.toThrow(/permission denied/);
    });
  });

  it("status changes and disconnect", async () => {
    await as(db, u.pm, async () => {
      await db.query(`select set_calendar_status('needs_reconnect', 'invalid_grant')`);
      expect((await one<{ status: string; last_error: string }>(`select status, last_error from calendar_connections`)).status).toBe("needs_reconnect");
      await db.query(`select set_calendar_status('connected')`);
      const row = await one<{ status: string; last_synced_at: string | null }>(`select status, last_synced_at from calendar_connections`);
      expect(row.status).toBe("connected");
      expect(row.last_synced_at).not.toBeNull();
      await expect(db.query(`select set_calendar_status('hacked')`)).rejects.toThrow(/Unknown status/);
      await db.query(`select disconnect_calendar()`);
      expect(await count(`select * from calendar_connections`)).toBe(0);
      expect((await one<{ t: string | null }>(`select calendar_token() as t`)).t).toBeNull();
    });
  });
});
