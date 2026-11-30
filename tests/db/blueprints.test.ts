// Store blueprints & playbook (migration 0016): who can request and read blueprints, that people
// can't write research results themselves, playbook rights, task idempotency.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "pm" | "marketing" | "team" | "finance" | "outsider", string>;
let org: string, orgB: string, client: string, bp: string, task: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);
const request = (who: string) =>
  one<{ id: string }>(`insert into store_blueprints (organization_id, client_id, brief, created_by) values ($1, $2, '{"sells":"glasses"}', $3) returning id`, [org, client, who]);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "pm", "marketing", "team", "finance", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.pm, "project_manager"], [u.marketing, "marketing"], [u.team, "team"], [u.finance, "finance"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Óptica') returning id`, [org])).id;
});

describe("store blueprints", () => {
  it("sales roles request them; team and finance can't", async () => {
    await as(db, u.marketing, async () => {
      bp = (await request(u.marketing)).id;
    });
    for (const k of ["team", "finance"] as const) {
      await as(db, u[k], async () => {
        await expect(request(u[k])).rejects.toThrow(/row-level security/);
        expect(await count(`select * from store_blueprints`)).toBe(0);
      });
    }
    await as(db, u.pm, async () => expect(await count(`select * from store_blueprints`)).toBe(1));
    await as(db, u.outsider, async () => expect(await count(`select * from store_blueprints where organization_id = $1`, [org])).toBe(0));
  });

  it("nobody can fake research results through the API", async () => {
    await as(db, u.admin, async () => {
      await expect(
        db.query(`insert into store_blueprints (organization_id, client_id, brief, created_by, status, content) values ($1, $2, '{}', $3, 'ready', '{"x":1}')`, [org, client, u.admin]),
      ).rejects.toThrow(/row-level security/);
      await expect(db.query(`update store_blueprints set status = 'ready' where id = $1`, [bp])).rejects.toThrow(/permission denied/);
    });
  });

  it("the requester or an admin deletes; others can't", async () => {
    const other = await as(db, u.pm, () => request(u.pm));
    await as(db, u.marketing, async () => expect((await db.query(`delete from store_blueprints where id = $1 returning id`, [other.id])).rows).toHaveLength(0));
    await as(db, u.admin, async () => expect((await db.query(`delete from store_blueprints where id = $1 returning id`, [other.id])).rows).toHaveLength(1));
  });

  it("checklist tasks are recorded once", async () => {
    task = (await one<{ id: string }>(`insert into tasks (organization_id, title) values ($1, 'Set up Markets') returning id`, [org])).id;
    await as(db, u.marketing, async () => {
      await db.query(`insert into store_blueprint_tasks (organization_id, blueprint_id, checklist_index, task_id) values ($1, $2, 0, $3)`, [org, bp, task]);
      await expect(db.query(`insert into store_blueprint_tasks (organization_id, blueprint_id, checklist_index, task_id) values ($1, $2, 0, $3)`, [org, bp, task])).rejects.toThrow(
        /duplicate key/,
      );
    });
    await as(db, u.team, async () => expect(await count(`select * from store_blueprint_tasks`)).toBe(0));
  });
});

describe("Güfi playbook", () => {
  it("admins and PMs write it; every member reads it; other workspaces don't", async () => {
    await as(db, u.pm, () => db.query(`insert into shopify_playbooks (organization_id, content) values ($1, 'We use Klaviyo.')`, [org]));
    await as(db, u.marketing, async () => {
      expect((await one<{ content: string }>(`select content from shopify_playbooks`)).content).toBe("We use Klaviyo.");
      expect((await db.query(`update shopify_playbooks set content = 'x' returning 1`)).rows).toHaveLength(0);
    });
    await as(db, u.team, async () => expect(await count(`select * from shopify_playbooks`)).toBe(1));
    await as(db, u.outsider, async () => expect(await count(`select * from shopify_playbooks where organization_id = $1`, [org])).toBe(0));
    await as(db, u.admin, async () => expect((await db.query(`update shopify_playbooks set content = 'We use Klaviyo and Judge.me.' returning 1`)).rows).toHaveLength(1));
  });
});
