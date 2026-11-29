// Tasks (migration 0009): visibility by role/project/assignment, history, subtasks, ordering.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "pm" | "designer" | "dev" | "finance" | "outsider", string>;
let org: string, orgB: string, project: string, project2: string, task: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "pm", "designer", "dev", "finance", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.pm, "project_manager"], [u.designer, "team"], [u.dev, "team"], [u.finance, "finance"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  const client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'C') returning id`, [org])).id;
  project = (await one<{ id: string }>(`insert into projects (organization_id, client_id, name) values ($1, $2, 'P1') returning id`, [org, client])).id;
  project2 = (await one<{ id: string }>(`insert into projects (organization_id, client_id, name) values ($1, $2, 'P2') returning id`, [org, client])).id;
  await db.query(`insert into project_members (organization_id, project_id, user_id) values ($1, $2, $3)`, [org, project, u.designer]);
});

describe("creating and seeing tasks", () => {
  it("project members add tasks to their project, not to other projects", async () => {
    await as(db, u.designer, async () => {
      task = (await one<{ id: string }>(`insert into tasks (organization_id, project_id, title) values ($1, $2, 'Homepage design') returning id`, [org, project])).id;
      await expect(db.query(`insert into tasks (organization_id, project_id, title) values ($1, $2, 'Nope')`, [org, project2])).rejects.toThrow(/row-level security/);
    });
  });

  it("team members see their projects' tasks; PMs and admins see everything; other orgs nothing", async () => {
    await as(db, u.pm, async () => {
      await db.query(`insert into tasks (organization_id, project_id, title) values ($1, $2, 'P2 task')`, [org, project2]);
    });
    await as(db, u.designer, async () => expect(await count(`select * from tasks`)).toBe(1));
    await as(db, u.dev, async () => expect(await count(`select * from tasks`)).toBe(0));
    await as(db, u.pm, async () => expect(await count(`select * from tasks`)).toBe(2));
    await as(db, u.admin, async () => expect(await count(`select * from tasks`)).toBe(2));
    await as(db, u.finance, async () => expect(await count(`select * from tasks`)).toBe(0));
    await as(db, u.outsider, async () => expect(await count(`select * from tasks where organization_id = $1`, [org])).toBe(0));
  });

  it("assigning someone lets them see and work on that task only", async () => {
    await as(db, u.designer, async () => {
      await db.query(`insert into task_assignees (organization_id, task_id, user_id) values ($1, $2, $3)`, [org, task, u.dev]);
    });
    await as(db, u.dev, async () => {
      expect(await count(`select * from tasks`)).toBe(1);
      await db.query(`update tasks set status = 'in_progress' where id = $1`, [task]);
      await db.query(`insert into task_comments (organization_id, task_id, body) values ($1, $2, 'Started')`, [org, task]);
    });
  });

  it("can't assign someone from another organization", async () => {
    await as(db, u.pm, async () => {
      await expect(db.query(`insert into task_assignees (organization_id, task_id, user_id) values ($1, $2, $3)`, [org, task, u.outsider])).rejects.toThrow(/foreign key/);
    });
  });

  it("internal tasks (no project) are private to their creator, assignees, admins and PMs", async () => {
    let internal = "";
    await as(db, u.finance, async () => {
      internal = (await one<{ id: string }>(`insert into tasks (organization_id, title) values ($1, 'Confirm ANIP with MB') returning id`, [org])).id;
    });
    await as(db, u.dev, async () => expect(await count(`select * from tasks where id = $1`, [internal])).toBe(0));
    await as(db, u.admin, async () => expect(await count(`select * from tasks where id = $1`, [internal])).toBe(1));
    await as(db, u.finance, async () => expect(await count(`select * from tasks where id = $1`, [internal])).toBe(1));
  });

  it("only admins, PMs or the creator delete a task", async () => {
    await as(db, u.dev, async () => {
      const r = await db.query(`delete from tasks where id = $1`, [task]);
      expect(r.affectedRows ?? 0).toBe(0);
    });
  });
});

describe("history, subtasks and state", () => {
  it("records creation, moves and assignments automatically; nobody writes history by hand", async () => {
    const kinds = (await db.query<{ kind: string }>(`select kind from task_events where task_id = $1 order by id`, [task])).rows.map((r) => r.kind);
    expect(kinds).toEqual(["created", "assigned", "status"]);
    await as(db, u.admin, async () => {
      await expect(db.query(`insert into task_events (organization_id, task_id, kind) values ($1, $2, 'status')`, [org, task])).rejects.toThrow(/permission denied/);
    });
  });

  it("stamps completion when done and clears it when reopened", async () => {
    await as(db, u.designer, async () => {
      await db.query(`update tasks set status = 'done' where id = $1`, [task]);
      expect((await one<{ c: string | null }>(`select completed_at as c from tasks where id = $1`, [task])).c).not.toBeNull();
      await db.query(`update tasks set status = 'review' where id = $1`, [task]);
      expect((await one<{ c: string | null }>(`select completed_at as c from tasks where id = $1`, [task])).c).toBeNull();
    });
  });

  it("subtasks stay in their task's project and don't nest; the dev assigned to the parent sees them", async () => {
    let sub = "";
    await as(db, u.designer, async () => {
      sub = (await one<{ id: string }>(`insert into tasks (organization_id, project_id, parent_task_id, title) values ($1, $2, $3, 'Mobile version') returning id`, [org, project, task])).id;
      await expect(
        db.query(`insert into tasks (organization_id, project_id, parent_task_id, title) values ($1, $2, $3, 'Deeper')`, [org, project, sub]),
      ).rejects.toThrow(/can't have their own subtasks/);
    });
    await as(db, u.pm, async () => {
      await expect(
        db.query(`insert into tasks (organization_id, project_id, parent_task_id, title) values ($1, $2, $3, 'Wrong project')`, [org, project2, task]),
      ).rejects.toThrow(/same project/);
    });
    await as(db, u.dev, async () => expect(await count(`select * from tasks where id = $1`, [sub])).toBe(1));
  });

  it("the blocked reason clears when unblocked", async () => {
    await as(db, u.designer, async () => {
      await db.query(`update tasks set blocked = true, blocked_reason = 'Waiting for logo files' where id = $1`, [task]);
      await db.query(`update tasks set blocked = false where id = $1`, [task]);
      expect((await one<{ r: string | null }>(`select blocked_reason as r from tasks where id = $1`, [task])).r).toBeNull();
    });
  });

  it("deleting a project removes its tasks and their history", async () => {
    await db.query(`delete from projects where id = $1`, [project2]);
    expect(await count(`select * from tasks where project_id = $1`, [project2])).toBe(0);
  });
});
