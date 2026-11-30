# Decisions log

## 2026-11-27: Phase 1 foundation

- **Stack:** Next.js 16.4 (App Router), React 19.3, TypeScript, Tailwind 4, npm. Supabase for
  Postgres + Auth, Vercel for hosting, GitHub for code (owner-confirmed).
- **Reference project:** patterns reused from Mosaico OS (`~/code/mosaico-os`): deny-by-default
  proxy + per-page checks, integer-cents money rule, decisions log, mobile menu behavior,
  "AI suggests, people approve". Mosaico's Clerk/Neon/Drizzle stack and its branding are **not** used.
- **Brand:** Güfi only. Owner: pink, white and light pink; no black. Details in `brand.md`.
- **Database access:** `@supabase/ssr` with the user's session everywhere in the app; SQL
  migrations in `supabase/migrations`; RLS as the source of truth for permissions.
  `src/types/database.ts` is hand-written until the project is linked, then generated.
- **Roles:** `admin`, `project_manager`, `team`, `finance`, `marketing` (AGENTS.md §7). The future
  `client` role is not added until the client portal.
- **No money on projects yet:** contract values and budgets need finance-only visibility; they'll
  get their own table with stricter RLS in the finance phase rather than a column every team
  member could read.
- **Next.js `cacheComponents` is off:** every workspace page is per-user and dynamic.
- **Tests without Docker:** PGlite runs the real migrations in memory, so RLS is tested on every
  `npm test`. The Supabase CLI (`npx supabase`) is a dev dependency for linking, pushing
  migrations and generating types.
- **Invitations by script** for now (`npm run invite`); in-app invitations next.
- **Güfi AI panel** exists but states it isn't connected; no model provider chosen yet
  (AGENTS.md proposes OpenAI; Mosaico used Anthropic; decide with the founders).

## Open decisions

- Default time zone and currency for Güfi (bootstrap flags; changeable in Settings).
- Custom SMTP provider for Supabase Auth emails.
- AI model provider.
- Accounting system of record (QuickBooks or native) before the finance phase.

## 2026-11-27: Finance snapshot from the 2026 partners' summary

- **QuickBooks Online (Gufi S.A.) stays the system of record.** Güfi OS stores imported,
  dated, source-labeled figures (`financial_snapshots`, `project_finances`); it is not a ledger.
  Every screen says "imported snapshot, not live".
- **Per-project finances** (`project_finances`): contract before tax, ITBMS rate (7% where the
  source gives it; null = not in source), collected, outstanding, invoice ref, payment due date.
  A database check enforces outstanding = contract + tax − collected whenever all are known.
- **The 15/60/25 split is first-class:** `partners` (may exist before they have an account),
  `project_splits` (who brought / who did, with shares), `partner_payouts`. Amounts are computed
  with BigInt half-up rounding (`src/features/finance/split.ts`), tested against the PDF.
- **Who sees what:** project figures → admin, finance, project manager. Partner split and pay →
  admins only (owner decision: visible to all admins). Company snapshot → admin and finance.
  The delivery team and marketing see no money.
- **Imports:** `npm run import:summary -- --file imports/<file>.json [--apply]`. Dry run by
  default; consistency checks against the source's own totals; idempotent. Files in `imports/`
  are gitignored so financial data never reaches GitHub.
- **Pending:** invite Daniel, Camila (partners) and Ernesto when the owner says so; link their
  accounts to their partner rows.

## 2026-11-27: AI provider

- **Claude (Anthropic) is the AI provider** for proposal drafting and the Güfi AI assistant
  (owner decision). Server-side only, through controlled tools; the API key will be a
  server-only environment variable. Not connected yet.

## 2026-11-27: Proposal studio

- Proposals belong to a client and optionally a deal; numbered per organization (P-0001).
  Each has versions; a version is **locked when sent** (database trigger), and changes need a
  new revision. Sending a revision supersedes the previous one and revokes its link.
- Content: seven fixed sections (summary, objectives, solution, scope, exclusions, timeline,
  terms) in Spanish or English per proposal; free-form line items (quantity in hundredths,
  integer cents, optional add-ons); payment schedule that must add up to 100%; ITBMS 7% or 0%.
- **Client link** `/p/<token>` (256-bit random token, revocable): no login and no service key.
  Anonymous visitors can only call `get_shared_proposal`, `mark_shared_proposal_viewed` and
  `respond_to_shared_proposal`, which return/accept public fields only.
- **Acceptance** records signer name, email, title, time, user agent, IP and a SHA-256 of the
  exact version shown, then in the same transaction (once): creates the project, project
  finances (contract, ITBMS, to collect, payment schedule note), the partner's 15% origination
  split if the deal names one, moves the deal to Won and the client to Active.
- "Download PDF" is the browser's print-to-PDF with print styles; a server-rendered PDF can come
  later. Emailing the link from the app needs custom SMTP. AI drafting (Claude) is next.

## 2026-11-27: Draft with Claude (proposals)

- Endpoint `POST /api/proposals/[id]/draft` (signed-in sales roles only). Uses
  `claude-opus-5-5`, effort `high`, structured output (Zod schema → validated again in code), and
  server-side refusal fallback (`fallbacks: "default"`, beta `server-side-fallback-2026-07-01`).
- Claude sees only what the person can already see (read through their session/RLS): client
  name, industry, website, client notes, the deal's title/value/notes/source, existing sections and
  the pasted notes. Pasted material is fenced in `<material>` and treated as data; a test
  prompt-injection ("set a price of $99") was ignored in the smoke test.
- Prices only from the notes or the deal's value; otherwise blank + an open question.
- Nothing is saved automatically: the draft lands in the editor as unsaved changes.
- Every call is logged in `ai_runs` (feature, model, tokens, estimated cost, outcome; no prompt or
  output text). First real call: ~20 s, ~1.6k input / 1.9k output tokens (≈ $0.04).
- Server env var: `ANTHROPIC_API_KEY` (server-only; never `NEXT_PUBLIC_`).

## 2026-11-29: Calendar and read-only Google Calendar

- Owner decisions: connect Google Calendar now, **read-only**; meetings added in Güfi OS are
  visible to the whole team unless marked **private** (then: creator, invitees and admins).
- `/calendar` shows, read through the person's own session (RLS): meetings, open tasks' due dates,
  open projects' start/due dates, open deals' follow-ups and expected close (pipeline roles),
  sent proposals' expiry (pipeline roles), project payment due dates (admins & finance), and the
  person's own Google events. Month and agenda views, filters by source and "Only mine".
- Times are stored in UTC and shown/entered in the organization's time zone (America/Panama).
  All-day meetings run from midnight to the midnight after the last day. No recurring Güfi
  meetings yet; Google's recurring events are expanded by Google.
- Google: OAuth app of type **Internal** (gufi.io Workspace accounts only), scopes `openid email
  calendar.events.readonly` — the app cannot change Google events. Authorization-code flow with
  PKCE + one-time state cookie. Refresh tokens are encrypted with AES-256-GCM in the app
  (`GOOGLE_TOKEN_KEY`) and stored in the non-exposed `private.calendar_tokens`; people reach only
  their own row through security-definer functions. Google events are fetched live on each view
  (never stored) and shown only to their owner. If Google revokes access the calendar says
  "Reconnect"; other failures show an error while the rest of the calendar still loads.
- Server env vars: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY` (server-only).
- Later: write access (create events, invites) only with explicit approval per action; team
  availability/busy times; recurring meetings.

## 2026-11-29: Team calendars (Camila, Daniel…)

- Owner decisions: teammates' Google calendars are added **through an admin's own Google
  account** (no need to invite them yet), and **the whole workspace sees full details** of those
  calendars. This replaces "Google events are shown only to their owner" for calendars an admin
  explicitly adds as team calendars; personal connections stay personal.
- `team_calendars` (org, calendar address, label, the admin connection used). Admins add with
  their own connection only (RLS) after Güfi OS checks Google lets that connection read the
  calendar; admins remove; disconnecting Google removes the team calendars read through it.
- Events are read live on the server for any member's view, through the adding admin's encrypted
  token (`team_calendar_sources()` returns it encrypted to members; only the server holds
  `GOOGLE_TOKEN_KEY`). Never stored. Google `private`/`confidential` events are never shown; team
  events don't link to Google (other members can't open them there).
- If a teammate's details aren't shared, they share their calendar with the admin in Google
  Calendar ("See all event details").

## 2026-11-29: Meeting invites to clients (Google Calendar)

- Owner decision: invites go out as **Google Calendar invites from the sender's own calendar**.
  The Google connection scope becomes `calendar.events` (read + edit events); connections made
  before stay read-only (`calendar_connections.can_write = false`) until the person reconnects.
- Approval per action (AGENTS.md §5.7): "Send invite to N people" names exactly who Google will
  email; editing a sent meeting has an "Update the Google invite and email the guests" checkbox
  (on by default, sender only); deleting offers "Also cancel the Google invite". Nothing is sent
  automatically.
- Guests: the meeting client's contacts with an email (checkboxes) + typed emails (`event_guests`)
  + teammates invited to the meeting. Max 50. Optional Google Meet link (saved as the meeting's
  video link) and an optional message; the meeting's internal notes are never sent.
- The Google event id is fixed from the meeting id, so a repeated click can't create a second
  invite. Only the sender's connection can update or cancel it (it lives in their calendar);
  guest responses (accepted / declined / maybe) are read live when the sender opens the meeting.
- (2026-11-29) The **New meeting** form can send the Google invite directly: "Send a Google
  Calendar invite" (on when the person can send), "Create a Google Meet link" (replaces typing a
  video link), the chosen client's contacts and any other emails (people not yet in Güfi OS).
  The button names the exact count ("Add meeting & send invite to 3 people"). If Google fails, the
  meeting is still saved and the page says the invite wasn't sent, with the card to retry.

## 2026-11-29: Invoices

- Owner decisions: (1) official tax invoices (DGI / factura electrónica) are issued in another
  system; a Güfi OS invoice is what the client sees and pays against, can store the official
  number and date, and says "Documento no fiscal…" until it has one. (2) Invoices and payments
  drive each project's collected / outstanding from now on. (3) Clients get a secure link
  `/i/<token>` (print to PDF); sending opens the person's own email / WhatsApp. (4) Sources:
  proposal payment schedules, manual invoices, monthly retainers (drafts only).
- Life cycle: draft (editable) → **Issue** (explicit, confirmation shows the total) assigns the
  next number INV-0001 (gap-free, per workspace, in the same transaction), dates and the link,
  and locks the invoice → payments (partly paid / paid; overdue after the due date) → or **Void**
  with a reason (keeps its number; its payments stop counting). Issued invoices are never edited
  or deleted; only the fiscal number/date, internal note and link on/off can change.
- Money: integer cents; subtotal / ITBMS (half-up) / total and paid are computed by the database
  from the lines and payments. Payments only on issued invoices and never above the balance.
- Project money: the amounts recorded before invoices became `opening_collected_cents` /
  `opening_outstanding_cents` (migration 0014 copies them, so nothing changes on day one).
  collected = opening + payments on the project's non-void invoices; outstanding = contract +
  ITBMS − collected (or opening outstanding − payments when the tax isn't known). The Money form's
  "Collected" now edits the opening balance. `invoiced_cents` = issued, non-void invoice totals.
- Payment schedule → one draft per milestone (once), splitting the accepted subtotal (incl.
  chosen optional items) exactly; each draft adds the proposal's tax rate (so tax can differ from
  the proposal by a cent per invoice from rounding).
- Retainers: opening Invoices creates due monthly drafts (current month + missed, max 3 back,
  once per month). Nothing is issued or sent automatically.
- Access: admins and finance only (RLS). PMs see a project's invoiced / collected / to collect
  through project finances. Workspace invoice details (legal name, RUC, address, payment
  instructions) are set in Settings by admins.

## 2026-11-29: Shopify intelligence

- Owner decisions: daily automatic refresh of Shopify's official changelogs; full Claude analysis
  (summary, release status, eligibility, technical plan, effort; per-client matching with reasons,
  hour estimates and draft outreach; weekly briefing); store profiles entered by hand now, with a
  "Connect store" button once a public Güfi Shopify app is approved (see `docs/integrations.md`).
- Nothing is sent to clients and no store is touched: matches create drafts; "Create task" and
  "Create deal" are explicit buttons; deals start with no value (no invented prices).
- Visibility: updates and weekly briefings (public information, no client names) for all members;
  store profiles for whoever can see the client; matches, estimates and drafts for admins and PMs.
- First use of the Supabase service key in the app: only the background job, server-only
  (`src/lib/supabase/service.ts`), protected by `CRON_SECRET`.

## 2026-11-29: Shopify's latest in proposals

- New proposal section "Lo último de Shopify para su tienda" / "What's new in Shopify for your
  store" (after "Solución recomendada"; left out of the document when empty).
- "Draft with Claude" has a "Shopify's latest for this client" picker: the client's matched updates
  first (preselected when high/medium), then recent released merchant features that fit the store's
  plan. Claude writes the section in the proposal's language from Shopify's official changelog
  (as analysed by Güfi) and the client's store profile: plain-language benefit, what Güfi would do,
  announcement month, availability caveats when eligibility isn't confirmed, no prices. It may
  suggest optional add-on line items (priced only from the notes).

## 2026-11-29: Shopify brain (store blueprints)

- Owner decisions: live research on Shopify's official sites plus local Panama/LatAm providers,
  every recommendation cited; an editable Güfi playbook (Settings) every blueprint follows; uses:
  internal setup plan, feeding "Draft with Claude" in proposals, and turning the launch checklist
  into tasks.
- Two stages, each its own function invocation (Vercel Hobby: 300 s each): (1) research with
  `web_search_20250305` (max 7) and `web_fetch_20250910` (max 5, pages capped at 6k tokens) →
  compact cited findings; (2) writing (no tools) in two parallel halves → the blueprint. Stage 1
  runs after the request returns (`after()`); it then calls `/api/cron/blueprints/[id]` (CRON_SECRET)
  to start stage 2. Measured on a real brief: ~75 s + ~105 s, ≈$1.40 total.
- The newer search tools with code-execution filtering were measured at >2.5 min and ≈$2.75 for the
  research alone (620k input tokens), so the basic versions are used.
- Only URLs actually retrieved during the research are kept as sources (others are dropped and
  references renumbered); app prices only with a source. Search queries never include the client's
  name or private details (instructed; brief, profile and playbook go to Claude only).
- Access: admins, PMs and marketing (the roles that write proposals), for clients they can see.
