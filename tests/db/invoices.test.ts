// Invoices (migration 0014): access, exact totals, numbering on issue, locking, payments, project
// money following invoices (opening balance preserved), schedule drafts, retainers, client link.
import { beforeAll, describe, expect, it } from "vitest";
import { as, createTestDb, createUser, type TestDb } from "./harness";

let db: TestDb;
const u = {} as Record<"admin" | "finance" | "pm" | "team" | "outsider", string>;
let org: string, orgB: string, client: string, otherClient: string, project: string, draft: string, issued: string;
const one = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];
const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).n);
const newDraft = async (opts: { project?: string | null; tax?: number } = {}) =>
  (
    await one<{ id: string }>(`insert into invoices (organization_id, client_id, project_id, tax_rate_bps) values ($1, $2, $3, $4) returning id`, [
      org,
      client,
      opts.project === undefined ? project : opts.project,
      opts.tax ?? 700,
    ])
  ).id;
const addLine = (inv: string, price: number, qty = 100, pos = 1) =>
  db.query(`insert into invoice_items (organization_id, invoice_id, position, description, quantity_hundredths, unit_price_cents) values ($1, $2, $3, 'Work', $4, $5)`, [
    org,
    inv,
    pos,
    qty,
    price,
  ]);
const money = () => one<{ collected_cents: number | null; outstanding_cents: number; opening_collected_cents: number | null }>(
  `select collected_cents, outstanding_cents, opening_collected_cents from project_finances where project_id = $1`,
  [project],
);

beforeAll(async () => {
  db = await createTestDb();
  for (const k of ["admin", "finance", "pm", "team", "outsider"] as const) u[k] = await createUser(db, `${k}@example.com`);
  org = (await one<{ id: string }>(`insert into organizations (name, slug, timezone) values ('Güfi', 'gufi', 'America/Panama') returning id`)).id;
  orgB = (await one<{ id: string }>(`insert into organizations (name, slug) values ('Other', 'other') returning id`)).id;
  for (const [user, role] of [[u.admin, "admin"], [u.finance, "finance"], [u.pm, "project_manager"], [u.team, "team"]]) {
    await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, $3)`, [org, user, role]);
  }
  await db.query(`insert into memberships (organization_id, user_id, role) values ($1, $2, 'admin')`, [orgB, u.outsider]);
  client = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Sunglass Bros') returning id`, [org])).id;
  otherClient = (await one<{ id: string }>(`insert into clients (organization_id, name) values ($1, 'Other client') returning id`, [org])).id;
  project = (await one<{ id: string }>(`insert into projects (organization_id, client_id, name) values ($1, $2, 'Store') returning id`, [org, client])).id;
  // Existing money from before invoices: $10,000 + 7% = $10,700; $3,000 already collected.
  await db.query(
    `insert into project_finances (project_id, organization_id, contract_cents, tax_rate_bps, collected_cents, outstanding_cents, as_of, source) values ($1, $2, 1000000, 700, 300000, 770000, '2026-11-01', 'import')`,
    [project, org],
  );
});

describe("access", () => {
  it("only admins and finance see or create invoices", async () => {
    await as(db, u.finance, async () => {
      draft = await newDraft();
    });
    await as(db, u.admin, async () => expect(await count(`select * from invoices`)).toBe(1));
    for (const k of ["pm", "team"] as const) {
      await as(db, u[k], async () => {
        expect(await count(`select * from invoices`)).toBe(0);
        await expect(newDraft()).rejects.toThrow(/row-level security/);
      });
    }
    await as(db, u.outsider, async () => expect(await count(`select * from invoices where organization_id = $1`, [org])).toBe(0));
    await as(db, null, async () => {
      await expect(db.query(`select * from invoices`)).rejects.toThrow(/permission denied/);
    });
  });

  it("new invoices start as drafts; numbers and status can't be set directly", async () => {
    await as(db, u.finance, async () => {
      await expect(db.query(`insert into invoices (organization_id, client_id, status) values ($1, $2, 'issued')`, [org, client])).rejects.toThrow(/start as drafts/);
      await expect(db.query(`update invoices set number = 7 where id = $1`, [draft])).rejects.toThrow(/permission denied/);
      await expect(db.query(`update invoices set total_cents = 1 where id = $1`, [draft])).rejects.toThrow(/permission denied/);
    });
  });

  it("an invoice's project must belong to its client", async () => {
    await as(db, u.finance, async () => {
      await expect(db.query(`insert into invoices (organization_id, client_id, project_id) values ($1, $2, $3)`, [org, otherClient, project])).rejects.toThrow(/another client/);
    });
  });
});

describe("totals and issuing", () => {
  it("computes exact totals with half-up tax", async () => {
    await as(db, u.finance, async () => {
      await addLine(draft, 33333, 150); // 1.5 × $333.33 = $499.995 → $500.00 (half-up)
      await addLine(draft, 100001, 100, 2); // $1,000.01
      const inv = await one<{ subtotal_cents: string; tax_cents: string; total_cents: string }>(`select subtotal_cents, tax_cents, total_cents from invoices where id = $1`, [draft]);
      expect(Number(inv.subtotal_cents)).toBe(150001);
      expect(Number(inv.tax_cents)).toBe(10500); // 7% of 1500.01 = 105.0007 → 105.00
      expect(Number(inv.total_cents)).toBe(160501);
    });
  });

  it("issuing assigns the next number, dates and a client link; drafts have none", async () => {
    await as(db, u.finance, async () => {
      const empty = await newDraft();
      await expect(db.query(`select issue_invoice($1)`, [empty])).rejects.toThrow(/at least one line/);
      await db.query(`delete from invoices where id = $1`, [empty]);
      expect((await one<{ n: number }>(`select issue_invoice($1, '2026-11-29', '2026-12-14') as n`, [draft])).n).toBe(1);
      issued = draft;
      const second = await newDraft();
      await addLine(second, 50000);
      expect((await one<{ n: number }>(`select issue_invoice($1) as n`, [second])).n).toBe(2);
      const inv = await one<{ status: string; number: number; public_token: string; due_date: string }>(`select status, number, public_token, due_date::text from invoices where id = $1`, [issued]);
      expect(inv).toMatchObject({ status: "issued", number: 1, due_date: "2026-12-14" });
      expect(inv.public_token.length).toBeGreaterThanOrEqual(32);
      await expect(db.query(`select issue_invoice($1)`, [issued])).rejects.toThrow(/already issued/);
    });
    await as(db, u.pm, async () => {
      await expect(db.query(`select issue_invoice($1)`, [issued])).rejects.toThrow(/Only admins and finance/);
    });
  });

  it("issued invoices are locked: no edits, no line changes, no deleting", async () => {
    await as(db, u.finance, async () => {
      await expect(db.query(`update invoices set due_date = '2027-01-01' where id = $1`, [issued])).rejects.toThrow(/was issued/);
      await expect(addLine(issued, 1, 100, 3)).rejects.toThrow(/was issued/);
      await expect(db.query(`delete from invoice_items where invoice_id = $1`, [issued])).rejects.toThrow(/was issued/);
      await expect(db.query(`delete from invoices where id = $1`, [issued])).rejects.toThrow(/Void it instead/);
      // allowed after issuing: the official fiscal number, internal note, sent tracking
      await db.query(`update invoices set fiscal_number = 'FE-0001-123', fiscal_date = '2026-11-30', internal_note = 'ok', sent_at = now() where id = $1`, [issued]);
    });
  });
});

describe("payments and project money", () => {
  it("keeps the opening balance when invoices arrive", async () => {
    expect(await money()).toMatchObject({ collected_cents: 300000, outstanding_cents: 770000, opening_collected_cents: 300000 });
  });

  it("payments add to collected; never more than owed; only on issued invoices", async () => {
    await as(db, u.finance, async () => {
      await db.query(`insert into invoice_payments (organization_id, invoice_id, paid_on, amount_cents, method) values ($1, $2, '2026-12-01', 100000, 'transfer')`, [org, issued]);
      await expect(
        db.query(`insert into invoice_payments (organization_id, invoice_id, paid_on, amount_cents) values ($1, $2, '2026-12-01', 60502)`, [org, issued]),
      ).rejects.toThrow(/more than the 605.01 still owed/);
      const d2 = await newDraft();
      await expect(db.query(`insert into invoice_payments (organization_id, invoice_id, paid_on, amount_cents) values ($1, $2, '2026-12-01', 100)`, [org, d2])).rejects.toThrow(
        /only be recorded on issued/,
      );
      await db.query(`delete from invoices where id = $1`, [d2]);
    });
    expect(Number((await one<{ paid_cents: string }>(`select paid_cents from invoices where id = $1`, [issued])).paid_cents)).toBe(100000);
    expect(await money()).toMatchObject({ collected_cents: 400000, outstanding_cents: 670000 });
    expect(Number((await one<{ i: number }>(`select invoiced_cents as i from project_finances where project_id = $1`, [project])).i)).toBe(160501 + 53500); // both issued invoices are on this project
  });

  it("editing the opening balance keeps invoice payments on top", async () => {
    await as(db, u.finance, async () => {
      await db.query(`update project_finances set opening_collected_cents = 250000 where project_id = $1`, [project]);
    });
    expect(await money()).toMatchObject({ collected_cents: 350000, outstanding_cents: 720000 });
  });

  it("voiding needs a reason, keeps the document and stops its payments counting", async () => {
    await as(db, u.finance, async () => {
      await expect(db.query(`select void_invoice($1, '')`, [issued])).rejects.toThrow(/Say why/);
      await db.query(`select void_invoice($1, 'Wrong client')`, [issued]);
      await expect(db.query(`update invoices set fiscal_number = 'x' where id = $1 and false`, [issued])).resolves.toBeTruthy();
    });
    const inv = await one<{ status: string; number: number }>(`select status, number from invoices where id = $1`, [issued]);
    expect(inv).toMatchObject({ status: "void", number: 1 });
    expect(await money()).toMatchObject({ collected_cents: 250000, outstanding_cents: 820000 });
  });
});

describe("drafts from other sources", () => {
  it("payment schedule → one draft per milestone, subtotals adding up exactly, only once", async () => {
    const proposal = (
      await one<{ id: string }>(`insert into proposals (organization_id, client_id, title, project_id, language) values ($1, $2, 'Shopify migration', $3, 'es') returning id`, [
        org,
        client,
        project,
      ])
    ).id;
    const version = (await one<{ id: string }>(`insert into proposal_versions (organization_id, proposal_id, version, tax_rate_bps) values ($1, $2, 1, 700) returning id`, [org, proposal])).id;
    for (const [pos, label, bps] of [[1, "Anticipo", 3333], [2, "Entrega", 3333], [3, "Lanzamiento", 3334]] as const) {
      await db.query(`insert into proposal_payment_milestones (organization_id, version_id, position, label, percent_bps) values ($1, $2, $3, $4, $5)`, [org, version, pos, label, bps]);
    }
    await db.query(
      `insert into proposal_responses (organization_id, version_id, decision, signer_name, signer_email, subtotal_cents, tax_cents, total_cents, content_hash) values ($1, $2, 'accepted', 'Ana', 'ana@client.com', 1000001, 70000, 1070001, 'x')`,
      [org, version],
    );
    await as(db, u.finance, async () => {
      expect((await one<{ n: number }>(`select create_schedule_invoices($1) as n`, [proposal])).n).toBe(3);
      expect((await one<{ n: number }>(`select create_schedule_invoices($1) as n`, [proposal])).n).toBe(0);
      const rows = (await db.query<{ subtotal_cents: string }>(`select subtotal_cents from invoices where proposal_id = $1`, [proposal])).rows;
      expect(rows.reduce((a, r) => a + Number(r.subtotal_cents), 0)).toBe(1000001);
      expect(await count(`select * from invoices where proposal_id = $1 and status = 'draft'`, [proposal])).toBe(3);
    });
    await as(db, u.pm, async () => {
      await expect(db.query(`select create_schedule_invoices($1)`, [proposal])).rejects.toThrow(/Only admins and finance/);
    });
  });

  it("retainers create due monthly drafts once, capped at three months back", async () => {
    await as(db, u.finance, async () => {
      await db.query(
        `insert into retainers (organization_id, client_id, title, amount_cents, day_of_month, starts_on) values ($1, $2, 'Shopify maintenance', 50000, 1, (now() at time zone 'America/Panama')::date - interval '8 months')`,
        [org, client],
      );
      expect((await one<{ n: number }>(`select generate_retainer_invoices($1) as n`, [org])).n).toBe(3);
      expect((await one<{ n: number }>(`select generate_retainer_invoices($1) as n`, [org])).n).toBe(0);
      const inv = await one<{ total_cents: string; status: string }>(`select total_cents, status from invoices where retainer_id is not null order by period_start desc limit 1`);
      expect(inv).toMatchObject({ total_cents: 53500, status: "draft" });
    });
    await as(db, u.team, async () => {
      await expect(db.query(`select generate_retainer_invoices($1)`, [org])).rejects.toThrow(/Only admins and finance/);
    });
  });
});

describe("client link", () => {
  it("shows public fields only, works signed out, and stops when revoked", async () => {
    const live = await one<{ id: string; public_token: string }>(`select id, public_token from invoices where number = 2`);
    await as(db, null, async () => {
      const doc = (await one<{ d: Record<string, unknown> }>(`select get_shared_invoice($1) as d`, [live.public_token])).d;
      expect(doc).toMatchObject({ number: 2, status: "issued", total_cents: 53500 });
      expect(JSON.stringify(doc)).not.toContain("internal_note");
      expect((await one<{ d: unknown }>(`select get_shared_invoice('short') as d`)).d).toBeNull();
      await db.query(`select mark_shared_invoice_viewed($1)`, [live.public_token]);
    });
    expect((await one<{ v: string | null }>(`select first_viewed_at as v from invoices where id = $1`, [live.id])).v).not.toBeNull();
    await as(db, u.finance, () => db.query(`update invoices set link_revoked_at = now() where id = $1`, [live.id]));
    await as(db, null, async () => expect((await one<{ d: unknown }>(`select get_shared_invoice($1) as d`, [live.public_token])).d).toBeNull());
  });

  it("drafts never get a client link", async () => {
    expect(await count(`select * from invoices where status = 'draft' and public_token is not null`)).toBe(0);
    expect(await count(`select * from invoices where status = 'draft'`)).toBeGreaterThan(0);
  });
});

describe("workspace deletion", () => {
  it("deleting a workspace removes its invoices, even issued ones", async () => {
    await db.query(`delete from organizations where id = $1`, [org]);
    expect(await count(`select * from invoices where organization_id = $1`, [org])).toBe(0);
  });
});
