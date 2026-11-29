// Team calendars (migration 0012): members read the list, admins add with their own Google
// connection only, the token comes back encrypted and only to members.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "admin2" | "team" | "outsider", string>;
let org: string, orgB: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);
const add = (who: string, calendar: string, label: string) =>
  db.query(`insert into team_calendars (organization_id, connection_user_id, calendar_id, label) values ($1, $2, $3, $4)`, [org, who, calendar, label]);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "admin2", "team", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.admin2, "admin"], [u.team, "team"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  for (const k of ["admin", "team", "outsider"] as const) {
    await as(db, u[k], () => db.query(`select save_calendar_connection($1, $2)`, [`${k}@gufi.io`, `cipher-${k}`]));
  }
});

describe("team calendars", () => {
  it("an admin adds a calendar with their own connection", async () => {
    await as(db, u.admin, () => add(u.admin, "daniel@gufi.io", "Daniel"));
  });

  it("can't use someone else's connection, can't add as a non-admin, can't add without a connection", async () => {
    await as(db, u.admin, async () => {
      await expect(add(u.team, "camila@gufi.io", "Camila")).rejects.toThrow(/row-level security/);
    });
    await as(db, u.team, async () => {
      await expect(add(u.team, "camila@gufi.io", "Camila")).rejects.toThrow(/row-level security/);
    });
    await as(db, u.admin2, async () => {
      await expect(add(u.admin2, "camila@gufi.io", "Camila")).rejects.toThrow(/foreign key/);
    });
    await as(db, u.outsider, async () => {
      await expect(add(u.outsider, "camila@gufi.io", "Camila")).rejects.toThrow(/row-level security|foreign key/);
    });
  });

  it("validates the address and prevents duplicates", async () => {
    await as(db, u.admin, async () => {
      await expect(add(u.admin, "Daniel@Gufi.io", "Daniel")).rejects.toThrow(/check/);
      await expect(add(u.admin, "not an email", "x")).rejects.toThrow(/check/);
      await expect(add(u.admin, "daniel@gufi.io", "Daniel again")).rejects.toThrow(/duplicate key/);
    });
  });

  it("every member sees the list; other workspaces don't", async () => {
    await as(db, u.team, async () => expect(await count(`select * from team_calendars`)).toBe(1));
    await as(db, u.outsider, async () => expect(await count(`select * from team_calendars where organization_id = $1`, [org])).toBe(0));
  });

  it("the sources function returns the encrypted token to members only", async () => {
    await as(db, u.team, async () => {
      const row = await one<{ calendar_id: string; connection_status: string; token_ciphertext: string }>(`select * from team_calendar_sources($1)`, [org]);
      expect(row).toMatchObject({ calendar_id: "daniel@gufi.io", connection_status: "connected", token_ciphertext: "cipher-admin" });
    });
    await as(db, u.outsider, async () => expect(await count(`select * from team_calendar_sources($1)`, [org])).toBe(0));
    await as(db, null, async () => {
      await expect(db.query(`select * from team_calendar_sources($1)`, [org])).rejects.toThrow(/permission denied/);
    });
  });

  it("only admins remove; there are no edits", async () => {
    await as(db, u.team, async () => {
      expect((await db.query(`delete from team_calendars returning id`)).rows).toHaveLength(0);
      await expect(db.query(`update team_calendars set label = 'x'`)).rejects.toThrow(/permission denied/);
    });
  });

  it("disconnecting Google removes the team calendars read through it", async () => {
    await as(db, u.admin, () => db.query(`select disconnect_calendar()`));
    expect(await count(`select * from team_calendars`)).toBe(0);
  });
});
