// Shopify intelligence (migration 0015): public updates are read-only for members; store
// profiles follow client visibility; matches are admin/PM only; workspaces stay separate.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "pm" | "designer" | "dev" | "outsider", string>;
let org: string, orgB: string, client: string, otherClient: string, update: string, store: string, storeB: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "pm", "designer", "dev", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Güfi', 'gufi') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.pm, "project_manager"], [u.designer, "team"], [u.dev, "team"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Sunglass Bros') returning id`, [org])).id;
  otherClient = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Hidden Co') returning id`, [org])).id;
  const project = (await one<{ id: string }>(`insert into projects (organization_id, client_id, name) values ($1, $2, 'Store') returning id`, [org, client])).id;
  await db.query(`insert into project_members (organization_id, project_id, user_id) values ($1, $2, $3)`, [org, project, u.designer]);
  // Written by the server job (service role)
  update = (
    await one<{ id: string }>(
      `insert into shopify_updates (source, url, title, published_at, categories, content, content_hash) values ('developer', 'https://shopify.dev/changelog/x', 'Checkout change', now(), '{API}', 'text', 'h1') returning id`,
    )
  ).id;
});

describe("public updates", () => {
  it("members read them; nobody writes them through the API; anon sees nothing", async () => {
    await as(db, u.dev, async () => {
      expect(await count(`select * from shopify_updates`)).toBe(1);
      await expect(db.query(`update shopify_updates set title = 'x'`)).rejects.toThrow(/permission denied/);
      await expect(
        db.query(`insert into shopify_updates (source, url, title, published_at, content_hash) values ('merchant', 'https://changelog.shopify.com/posts/y', 'x', now(), 'h')`),
      ).rejects.toThrow(/permission denied/);
    });
    await as(db, null, async () => {
      await expect(db.query(`select * from shopify_updates`)).rejects.toThrow(/permission denied/);
    });
  });

  it("only official Shopify URLs are stored", async () => {
    await expect(
      db.query(`insert into shopify_updates (source, url, title, published_at, content_hash) values ('merchant', 'https://evil.example/x', 'x', now(), 'h')`),
    ).rejects.toThrow(/check/);
  });
});

describe("store profiles", () => {
  it("admins and PMs add them; team members can't", async () => {
    await as(db, u.pm, async () => {
      store = (await one<{ id: string }>(`insert into client_stores (organization_id, client_id, domain, plan, markets) values ($1, $2, 'sunglassbros.com', 'plus', '{PA,CR}') returning id`, [org, client])).id;
      await db.query(`insert into client_stores (organization_id, client_id, domain) values ($1, $2, 'hidden.myshopify.com')`, [org, otherClient]);
    });
    await as(db, u.designer, async () => {
      await expect(db.query(`insert into client_stores (organization_id, client_id, domain) values ($1, $2, 'x.com')`, [org, client])).rejects.toThrow(/row-level security/);
    });
  });

  it("follow client visibility: designers see their project's client store only", async () => {
    await as(db, u.designer, async () => expect(await count(`select * from client_stores`)).toBe(1));
    await as(db, u.dev, async () => expect(await count(`select * from client_stores`)).toBe(0));
    await as(db, u.pm, async () => expect(await count(`select * from client_stores`)).toBe(2));
    await as(db, u.outsider, async () => expect(await count(`select * from client_stores where organization_id = $1`, [org])).toBe(0));
  });

  it("validate domains and plans and prevent duplicates", async () => {
    await as(db, u.admin, async () => {
      await expect(db.query(`insert into client_stores (organization_id, client_id, domain) values ($1, $2, 'Sunglass Bros')`, [org, client])).rejects.toThrow(/check/);
      await expect(db.query(`insert into client_stores (organization_id, client_id, domain, plan) values ($1, $2, 'a.com', 'gold')`, [org, client])).rejects.toThrow(/check/);
      await expect(db.query(`insert into client_stores (organization_id, client_id, domain) values ($1, $2, 'sunglassbros.com')`, [org, client])).rejects.toThrow(/duplicate key/);
    });
  });
});

describe("matches and briefings", () => {
  it("are created by the job; admins and PMs see and work them; team members don't", async () => {
    await db.query(`insert into shopify_matches (organization_id, update_id, store_id, relevance, reasons, estimate_cents) values ($1, $2, $3, 'high', 'Uses checkout extensibility', 150000)`, [org, update, store]);
    storeB = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'B') returning id`, [orgB])).id;
    const sB = (await one<{ id: string }>(`insert into client_stores (organization_id, client_id, domain) values ($1, $2, 'b.com') returning id`, [orgB, storeB])).id;
    await db.query(`insert into shopify_matches (organization_id, update_id, store_id, relevance, reasons) values ($1, $2, $3, 'low', 'x')`, [orgB, update, sB]);
    await as(db, u.pm, async () => {
      expect(await count(`select * from shopify_matches`)).toBe(1);
      await db.query(`update shopify_matches set status = 'reviewing'`);
      await expect(db.query(`update shopify_matches set estimate_cents = 1`)).rejects.toThrow(/permission denied/);
      await expect(db.query(`insert into shopify_matches (organization_id, update_id, store_id, relevance, reasons) values ($1, $2, $3, 'low', 'x')`, [org, update, store])).rejects.toThrow(
        /permission denied/,
      );
    });
    await as(db, u.designer, async () => expect(await count(`select * from shopify_matches`)).toBe(0));
  });

  it("a match can't point at another workspace's store", async () => {
    const sB = (await one<{ id: string }>(`select id from client_stores where organization_id = $1`, [orgB])).id;
    const update2 = (
      await one<{ id: string }>(`insert into shopify_updates (source, url, title, published_at, content_hash) values ('merchant', 'https://changelog.shopify.com/posts/z', 'z', now(), 'h') returning id`)
    ).id;
    await expect(db.query(`insert into shopify_matches (organization_id, update_id, store_id, relevance, reasons) values ($1, $2, $3, 'low', 'x')`, [org, update2, sB])).rejects.toThrow(/foreign key/);
  });

  it("briefings are readable by every member of their workspace only", async () => {
    await db.query(`insert into shopify_briefings (organization_id, week_start, content) values ($1, '2026-11-30', '{}')`, [org]);
    await as(db, u.dev, async () => expect(await count(`select * from shopify_briefings`)).toBe(1));
    await as(db, u.outsider, async () => expect(await count(`select * from shopify_briefings where organization_id = $1`, [org])).toBe(0));
    await expect(db.query(`insert into shopify_briefings (organization_id, week_start, content) values ($1, '2026-12-01', '{}')`, [org])).rejects.toThrow(/check/);
  });
});
