# Integrations

| Integration | What it does | Direction | Credentials (env, server-only) | Status |
| --- | --- | --- | --- | --- |
| Supabase | Database, auth, RLS | — | `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SECRET_KEY` (scripts + daily job only) | Live |
| Anthropic Claude | Proposal drafting; Shopify analysis, matching, briefings | Outbound API | `ANTHROPIC_API_KEY` | Live |
| Google Calendar | Read events; send meeting invites the person explicitly sends | Per person (OAuth, encrypted refresh token) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY` | Live |
| Shopify changelogs | Daily read of public RSS feeds | Inbound, read-only, public | none | Live |
| Web research (Claude server tools) | Store blueprints: search + fetch official Shopify pages and local providers | Through Anthropic | `ANTHROPIC_API_KEY` | Live |
| Shopify stores (Admin API) | Read plan, markets, B2B, themes per client store | — | — | Not built (see below) |

## Shopify intelligence

- **Sources (verified 2026-11-29):** `https://changelog.shopify.com/feed.xml` (merchant, ≈31/month) and
  `https://shopify.dev/changelog/feed.xml` (developer, ≈50/month). Both are RSS with categories (e.g.
  "Action Required", "Breaking API Change"). Shopify Editions has no feed and isn't ingested.
- **Daily job:** Vercel Cron (`vercel.json`, 11:00 UTC) → `GET /api/cron/shopify` with
  `Authorization: Bearer $CRON_SECRET`. Steps: fetch and upsert by URL (content hash detects edits;
  first run keeps 60 days) → Claude analysis of new/changed items (max 40 per run, 5 at a time) →
  matching against each workspace's store profiles (skips low-urgency items; remembers what it
  checked in `shopify_reviews`) → weekly briefing per workspace (public updates only) → a `job_runs`
  row with counts, tokens, estimated cost and errors. Runs stop starting new work after 240 s. Admins
  can also press "Refresh now". Failed or stale runs (>36 h) show in red on the page.
- **Cost:** about $3–6/month with Claude Opus 5.5 at ≈80 updates/month (tracked per run in `job_runs.stats`).
- **Untrusted text:** feed text is stripped to plain text and passed to Claude inside `<material>`
  tags with instructions to treat it as data. It's displayed as plain text, never as HTML.
- **Connecting stores (later):** Shopify (docs read 2026-11-29) no longer allows new admin-created
  custom apps; a custom-distribution app installs on one store or one Plus organization, and since
  2026-11-20 needs an IP allowlist for stores outside your organization (Vercel would need static
  IPs); installing on many unrelated stores requires a public (listed or unlisted) app with App
  Review. Plan: register a public unlisted Güfi app; then add "Connect store" (OAuth, expiring
  offline tokens, read_markets / read_companies / read_themes) to fill the profile. Other installed
  apps can't be listed through the API, so "key apps" stays manual.
