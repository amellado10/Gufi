import { createHash } from "node:crypto";

// Shopify's official changelogs (RSS). Feed text is untrusted data: it's parsed, stripped to plain
// text and stored; it is never interpreted as instructions.

export type ShopifySource = "merchant" | "developer";

export const FEEDS: Record<ShopifySource, { url: string; label: string; site: RegExp }> = {
  merchant: { url: "https://changelog.shopify.com/feed.xml", label: "Shopify changelog (merchants)", site: /^https:\/\/changelog\.shopify\.com\// },
  developer: { url: "https://shopify.dev/changelog/feed.xml", label: "Shopify developer changelog", site: /^https:\/\/shopify\.dev\// },
};

export type FeedItem = { source: ShopifySource; url: string; title: string; publishedAt: string; categories: string[]; content: string; contentHash: string };

const MAX_CONTENT = 20_000;

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
const safeChar = (n: number) => (Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

// The text inside an XML element: CDATA unwrapped, entities decoded.
function textOf(raw: string): string {
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return cdata ? cdata[1] : decodeEntities(raw);
}

function tagValues(item: string, tag: string): string[] {
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g");
  return [...item.matchAll(re)].map((m) => textOf(m[1]).trim());
}

// HTML → readable plain text (paragraphs, list bullets, code kept as text).
export function htmlToText(html: string): string {
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|h[1-6]|ul|ol|pre|table|tr|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_CONTENT);
}

export function contentHash(item: Pick<FeedItem, "title" | "content" | "categories">): string {
  return createHash("sha256").update(JSON.stringify([item.title, item.content, item.categories])).digest("hex");
}

export function parseFeed(xml: string, source: ShopifySource): FeedItem[] {
  const out: FeedItem[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/g)) {
    const item = m[1];
    const url = (tagValues(item, "link")[0] ?? tagValues(item, "guid")[0] ?? "").trim();
    const title = htmlToText(tagValues(item, "title")[0] ?? "").slice(0, 500);
    const published = new Date(tagValues(item, "pubDate")[0] ?? "");
    if (!FEEDS[source].site.test(url) || url.length > 600 || !title || Number.isNaN(published.getTime()) || seen.has(url)) continue;
    seen.add(url);
    const categories = [...new Set(tagValues(item, "category").map((c) => htmlToText(c).slice(0, 80)).filter(Boolean))].slice(0, 20);
    const content = htmlToText(tagValues(item, "description")[0] ?? tagValues(item, "content:encoded")[0] ?? "");
    out.push({ source, url, title, publishedAt: published.toISOString(), categories, content, contentHash: contentHash({ title, content, categories }) });
  }
  return out;
}

export async function fetchFeed(source: ShopifySource): Promise<FeedItem[]> {
  const res = await fetch(FEEDS[source].url, {
    headers: { "user-agent": "GufiOS/1.0 (+https://os.gufi.io)", accept: "application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${FEEDS[source].label} answered ${res.status}.`);
  const xml = await res.text();
  if (xml.length > 12_000_000) throw new Error(`${FEEDS[source].label} is unexpectedly large.`);
  if (!/<rss\b|<feed\b/.test(xml.slice(0, 2000))) throw new Error(`${FEEDS[source].label} didn't return a feed.`);
  return parseFeed(xml, source);
}
