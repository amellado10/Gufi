// Migration 0010: commission follows the deal; project expenses access.
import { beforeAll, describe, expect, it } from "vitest";
import { applyMigrations, as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "pm" | "team" | "finance" | "marketing", string>;
let org: string, client: string, project: string, deal: string, camila: string, daniel: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);
const origination = async () => (await db.query<{ partner_id: string; percent_bps: number }>(`select partner_id, percent_bps from project_splits where project_id = $1 and role = 'origination'`, [project])).rows;

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "pm", "team", "finance", "marketing"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.pm, "project_manager"], [u.team, "team"], [u.finance, "finance"], [u.marketing, "marketing"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Sunglass Bros') returning id`, [org])).id;
  project = (await one<{ id: string }>(`insert into projects (organization_id, client_id, name) values ($1, $2, 'Revamp') returning id`, [org, client])).id;
  camila = (await one<{ id: string }>(`insert into partners (organization_id, full_name) values ($1, 'Camila') returning id`, [org])).id;
  daniel = (await one<{ id: string }>(`insert into partners (organization_id, full_name) values ($1, 'Daniel') returning id`, [org])).id;
  const won = (await one<{ id: string }>(`select id from pipeline_stages where organization_id = $1 and key = 'won'`, [org])).id;
  deal = (await one<{ id: string }>(`insert into opportunities (organization_id, client_id, title, stage_id, won_project_id) values ($1, $2, 'Revamp', $3, $4) returning id`, [org, client, won, project])).id;
});

describe("commission follows the deal", () => {
  it("setting a partner on a won deal gives them 15% on the project (the Sunglass Bros case)", async () => {
    await as(db, u.marketing, async () => {
      await db.query(`update opportunities set brought_by_kind = 'partner', brought_by_partner_id = $1 where id = $2`, [camila, deal]);
    });
    expect(await origination()).toEqual([{ partner_id: camila, percent_bps: 1500 }]);
  });
  it("changing the partner moves the 15%; Güfi or none removes it", async () => {
    await db.query(`update opportunities set brought_by_partner_id = $1 where id = $2`, [daniel, deal]);
    expect(await origination()).toEqual([{ partner_id: daniel, percent_bps: 1500 }]);
    await db.query(`update opportunities set brought_by_kind = 'gufi', brought_by_partner_id = null where id = $1`, [deal]);
    expect(await origination()).toEqual([]);
  });
  it("other deal edits don't touch a commission set on the project", async () => {
    await db.query(`insert into project_splits (organization_id, project_id, partner_id, role, percent_bps) values ($1, $2, $3, 'origination', 1500)`, [org, project, camila]);
    await db.query(`update opportunities set title = 'Revamp 2', value_cents = 100 where id = $1`, [deal]);
    expect(await origination()).toEqual([{ partner_id: camila, percent_bps: 1500 }]);
  });
  it("the migration backfills won deals whose partner was set after the project existed", async () => {
    const old = await createTestDb({ until: "20261129000010" });
    const q = async <T>(sql: string, params: unknown[] = []) => (await old.query<T>(sql, params)).rows[0];
    const o = (await q<{ id: string }>(`insert into organizations (name, slug) values ('G', 'gg') returning id`)).id;
    const c = (await q<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'C') returning id`, [o])).id;
    const p = (await q<{ id: string }>(`insert into projects (organization_id, client_id, name) values ($1, $2, 'P') returning id`, [o, c])).id;
    const pa = (await q<{ id: string }>(`insert into partners (organization_id, full_name) values ($1, 'Camila') returning id`, [o])).id;
    const st = (await q<{ id: string }>(`select id from pipeline_stages where organization_id = $1 and key = 'won'`, [o])).id;
    await old.query(`insert into opportunities (organization_id, client_id, title, stage_id, won_project_id, brought_by_kind, brought_by_partner_id) values ($1, $2, 'D', $3, $4, 'partner', $5)`, [o, c, st, p, pa]);
    await applyMigrations(old, { from: "20261129000010" });
    expect((await old.query(`select percent_bps from project_splits where project_id = $1 and role = 'origination'`, [p])).rows).toEqual([{ percent_bps: 1500 }]);
  });
});

describe("project expenses", () => {
  it("admins, finance and PMs add and see expenses; team and marketing don't", async () => {
    for (const who of [u.admin, u.finance, u.pm]) {
      await as(db, who, async () => {
        await db.query(`insert into project_expenses (organization_id, project_id, spent_on, description, category, amount_cents) values ($1, $2, '2026-11-20', 'Theme license', 'software', 18000)`, [org, project]);
      });
    }
    await as(db, u.pm, async () => expect(await count(`select * from project_expenses`)).toBe(3));
    for (const who of [u.team, u.marketing]) {
      await as(db, who, async () => {
        expect(await count(`select * from project_expenses`)).toBe(0);
        await expect(db.query(`insert into project_expenses (organization_id, project_id, spent_on, description, amount_cents) values ($1, $2, '2026-11-20', 'x', 1)`, [org, project])).rejects.toThrow(/row-level security/);
      });
    }
  });
  it("PMs delete only their own; admins and finance delete any; amounts must be positive", async () => {
    await as(db, u.pm, async () => {
      const r = await db.query(`delete from project_expenses where created_by <> $1`, [u.pm]);
      expect(r.affectedRows ?? 0).toBe(0);
      const mine = await db.query(`delete from project_expenses where created_by = $1`, [u.pm]);
      expect(mine.affectedRows).toBe(1);
      await expect(db.query(`insert into project_expenses (organization_id, project_id, spent_on, description, amount_cents) values ($1, $2, '2026-11-20', 'x', 0)`, [org, project])).rejects.toThrow(/check constraint/);
    });
    await as(db, u.finance, async () => {
      const r = await db.query(`delete from project_expenses`);
      expect(r.affectedRows).toBe(2);
    });
  });
});
