import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentHash, htmlToText, parseFeed, type FeedItem } from "@/integrations/shopify/feeds";
import { isAuthorizedCron } from "@/features/shopify/cron-auth";
import { planIngest, weekStartOf } from "@/features/shopify/job";
import { cleanAnalysis, hoursLabel, isStale, storeInput, type Analysis } from "@/features/shopify/model";

const fixture = (name: string) => readFileSync(join(__dirname, "..", "fixtures", name), "utf8");

describe("Shopify feeds (saved from the real feeds)", () => {
  it("parses the merchant changelog", () => {
    const items = parseFeed(fixture("shopify-merchant.xml"), "merchant");
    expect(items).toHaveLength(4);
    for (const it of items) {
      expect(it.url).toMatch(/^https:\/\/changelog\.shopify\.com\//);
      expect(it.title.length).toBeGreaterThan(3);
      expect(Number.isNaN(Date.parse(it.publishedAt))).toBe(false);
      expect(it.content).not.toMatch(/<[a-z]/i);
      expect(it.contentHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("parses the developer changelog with its categories", () => {
    const items = parseFeed(fixture("shopify-developer.xml"), "developer");
    expect(items).toHaveLength(4);
    expect(items[0].url).toMatch(/^https:\/\/shopify\.dev\//);
    expect(items.some((i) => i.categories.includes("API"))).toBe(true);
  });

  it("refuses links outside the official site and broken items", () => {
    const xml = `<rss><channel>
      <item><title>Fake</title><link>https://evil.example/x</link><pubDate>Wed, 25 Nov 2026 12:00:00 -0500</pubDate></item>
      <item><title>No date</title><link>https://changelog.shopify.com/posts/a</link></item>
      <item><title><![CDATA[Real & good]]></title><link>https://changelog.shopify.com/posts/b</link><pubDate>Wed, 25 Nov 2026 12:00:00 -0500</pubDate>
        <description><![CDATA[<p>Hello <b>world</b></p><ul><li>one</li><li>two</li></ul><script>alert(1)</script>]]></description><category>Admin</category></item>
    </channel></rss>`;
    const items = parseFeed(xml, "merchant");
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Real & good");
    expect(items[0].content).toBe("Hello world\n\n- one\n- two");
    expect(items[0].categories).toEqual(["Admin"]);
  });

  it("turns HTML into readable text and decodes entities", () => {
    expect(htmlToText("<p>A&amp;B &lt;tag&gt; &#8212; &#x2014;</p><p>Next</p>")).toBe("A&B <tag> — —\nNext");
  });

  it("hashes title, content and categories", () => {
    const a = contentHash({ title: "t", content: "c", categories: ["x"] });
    expect(a).toBe(contentHash({ title: "t", content: "c", categories: ["x"] }));
    expect(a).not.toBe(contentHash({ title: "t", content: "c2", categories: ["x"] }));
  });
});

describe("daily job helpers", () => {
  const item = (url: string, hash: string) => ({ url, contentHash: hash }) as FeedItem;
  it("inserts new items, updates changed ones, skips unchanged", () => {
    const existing = new Map([
      ["a", "h1"],
      ["b", "h2"],
    ]);
    const plan = planIngest(existing, [item("a", "h1"), item("b", "CHANGED"), item("c", "h3")]);
    expect(plan.inserts.map((i) => i.url)).toEqual(["c"]);
    expect(plan.updates.map((i) => i.url)).toEqual(["b"]);
  });

  it("finds the Monday of a week", () => {
    expect(weekStartOf("2026-11-29")).toBe("2026-11-23"); // Sunday
    expect(weekStartOf("2026-11-30")).toBe("2026-11-30"); // Monday
    expect(weekStartOf("2026-12-03")).toBe("2026-11-30");
  });

  it("flags stale data after 36 hours", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    expect(isStale(null, now)).toBe(true);
    expect(isStale("2026-11-28T12:00:00Z", now)).toBe(false);
    expect(isStale("2026-11-27T23:00:00Z", now)).toBe(true);
  });
});

describe("cron secret", () => {
  const secret = "s".repeat(40);
  it("accepts only the exact bearer secret", () => {
    expect(isAuthorizedCron(`Bearer ${secret}`, secret)).toBe(true);
    expect(isAuthorizedCron(`Bearer ${secret}x`, secret)).toBe(false);
    expect(isAuthorizedCron(null, secret)).toBe(false);
    expect(isAuthorizedCron("Bearer short", "short")).toBe(false); // weak secrets are refused
    expect(isAuthorizedCron(`Bearer ${secret}`, undefined)).toBe(false);
  });
});

describe("store profiles and AI output", () => {
  it("normalizes the store form", () => {
    const r = storeInput.parse({
      client_id: "3f2a9c1e-8b7d-4e6f-a5c4-b3d2e1f0a9b8",
      domain: "https://Brand.com/collections",
      plan: "plus",
      markets: "pa, cr; CO",
      business_model: "both",
      storefront: "theme",
      theme_name: "",
      apps: "Klaviyo\nJudge.me, ReCharge",
      api_version: "2026-10",
      custom_apps: "",
      goals: "",
      notes: "",
    });
    expect(r).toMatchObject({ domain: "brand.com", markets: ["PA", "CR", "CO"], apps: ["Klaviyo", "Judge.me", "ReCharge"], theme_name: null });
    expect(storeInput.safeParse({ ...r, domain: "not a domain", markets: "", apps: "", api_version: "", theme_name: "", custom_apps: "", goals: "", notes: "" }).success).toBe(false);
    expect(storeInput.safeParse({ ...r, markets: "Panama", apps: "", api_version: "", theme_name: "", custom_apps: "", goals: "", notes: "", domain: "a.com" }).success).toBe(false);
  });

  it("clamps the analysis and drops invented-looking deadlines", () => {
    const a = cleanAnalysis({
      summary: "x".repeat(5000),
      why_it_matters: "y",
      kind: "breaking",
      urgency: "critical",
      audience: "developers",
      release_status: "generally_available",
      eligible_plans: ["plus", "plus"],
      regions: "All",
      prerequisites: [],
      deadline: "soon",
      technical_plan: Array(20).fill("step"),
      testing: "",
      effort: "days",
      agency_angle: "",
      uncertainty: "",
    } satisfies Analysis);
    expect(a.summary).toHaveLength(1500);
    expect(a.deadline).toBeNull();
    expect(a.eligible_plans).toEqual(["plus"]);
    expect(a.technical_plan).toHaveLength(10);
  });

  it("labels hour estimates", () => {
    expect(hoursLabel(4, 8)).toBe("4–8 h (estimate)");
    expect(hoursLabel(null, 6)).toBe("6 h (estimate)");
    expect(hoursLabel(null, null)).toBeNull();
  });
});
