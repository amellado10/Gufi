# Security model (Phase 1)

Three locks, from outside in:

1. **Proxy** (`src/proxy.ts`): refreshes the Supabase session on every request and sends
   signed-out visitors to `/sign-in`. Optimistic only.
2. **Data access layer** (`src/lib/auth.ts`): every page and server action calls
   `requireWorkspace()` / `requirePermission()`; actions also check `can(role, …)` before writing.
3. **Row-level security** in Postgres: the final authority. The app talks to Supabase only as the
   signed-in user (publishable key + user session). There is **no service-role client in the app**;
   the secret key is used only by `scripts/bootstrap.ts` and `scripts/invite.ts` on an admin's machine.

## Roles (per organization, `public.memberships.role`)

| | Clients | Contacts | Projects | Assign team | Settings / audit |
| --- | --- | --- | --- | --- | --- |
| `admin` | read, write, delete | read, write, delete | read, write, delete | ✓ | ✓ |
| `project_manager` | read, write | read, write, delete | read, write | ✓ | — |
| `team` | only clients of their projects | — | only assigned projects | — | — |
| `finance` | read | read | read | — | — |
| `marketing` | read, write | read, write | — | — | — |

Memberships and roles can't be changed from the app at all (no UPDATE/INSERT grant); only the
admin scripts can. Users can edit their own name/avatar/locale, never their email.

## Database guarantees

- RLS enabled on every table; `anon` has no privileges on any table.
- Composite foreign keys `(organization_id, …)` make cross-organization links impossible
  (a project can't point at another organization's client; you can't assign someone from another
  organization).
- `organization_id` can never be changed on an existing row (trigger).
- `created_by` must equal the signed-in user (no spoofing).
- Duplicate companies are blocked per organization by name (case/whitespace-insensitive) and domain.
- Every insert/update/delete on memberships, clients, contacts, projects and assignments, plus
  organization changes, is written to `audit_logs` with the actor; only admins can read it, and
  nobody can edit or delete it from the app.
- Policy helper functions live in a `private` schema that isn't exposed through the API.

## Tested

`tests/db/rls.test.ts` runs the real migration in an in-memory Postgres (PGlite) on top of a
Supabase stand-in (`supabase/tests/support/supabase-stub.sql`) and checks all of the above with
eight users across two organizations, including the negative cases. Loosening a policy was
confirmed to make the suite fail.

Not covered by the local tests: Supabase's real Auth service, email links and cookie handling.
Verify those once a development Supabase project is connected.

## Other measures

- Sign-in errors don't reveal whether an email has an account; emailed sign-in links are only
  sent to existing users.
- Invite links sent by hand (`npm run invite -- --link`) open `/auth/accept`, which only verifies
  the one-time token on a button press (POST), so link previews and scanners can't use it up. Only
  `invite` and `recovery` tokens are accepted there; the page is `noindex` with no referrer
  (`src/lib/accept-link.ts`, `tests/unit/accept-link.test.ts`).
- `?next=` redirects are limited to paths inside the app (`src/lib/safe-redirect.ts`).
- Client websites are normalized to `http(s)` URLs before being rendered as links.
- Database errors are mapped to friendly messages; raw errors aren't sent to the browser.
- Google Calendar (read-only): OAuth with PKCE and a one-time state cookie bound to the signed-in
  user; refresh tokens are AES-256-GCM encrypted with a server-only key (`GOOGLE_TOKEN_KEY`) and
  kept in the non-exposed `private` schema, reachable only through functions scoped to
  `auth.uid()`. Google events are never stored and only shown to their owner. Event text from
  Google is displayed as plain text; links are limited to google.com.
- Meetings (`events`): team-visible unless private (creator, invitees, admins); only the creator
  or an admin edits/deletes; invitees must be members (`tests/db/calendar.test.ts`).
- Team calendars (`team_calendars`): any member sees them (owner decision); only admins add, and
  only with their own Google connection. The server reads them with that admin's token, which
  members' requests receive **encrypted** from `team_calendar_sources()` and can't use without
  the server key. Google private/confidential events are dropped (`tests/db/team-calendars.test.ts`,
  `tests/unit/team-calendars.test.ts`).
- Meeting invites: Google writes happen only from explicit actions by the sender, through their
  own connection (`calendar.events`), into their own calendar. The send button states the exact
  recipient count; internal notes are never sent. Guests (`event_guests`) follow the meeting's
  visibility and only the creator or an admin manages them (`tests/db/meeting-invites.test.ts`).
- Invoices (`invoices`, `invoice_items`, `invoice_payments`, `retainers`): admins and finance only.
  Totals, number, status, link token and void fields can't be written directly (column grants);
  issuing, voiding, schedule drafts and retainer drafts go through security-definer functions
  that re-check the role. Issued invoices are locked by a trigger. The client link
  (`get_shared_invoice`) returns public fields only (never internal notes), only for issued or
  void invoices whose link is on (`tests/db/invoices.test.ts`).
- Background job: the only app code that uses `SUPABASE_SECRET_KEY` (bypasses RLS) is the daily
  Shopify job (`src/lib/supabase/service.ts`, server-only), reachable only from Vercel Cron with
  `CRON_SECRET` (constant-time check, ≥32 characters) or an admin's "Refresh now". It writes public
  Shopify data and per-workspace matches/briefings; it never reads financial data and sends Claude
  store profiles only (no contacts or money). Shopify tables: updates/job runs read-only for members;
  store profiles follow client visibility; matches admin/PM only (`tests/db/shopify.test.ts`).
- Store blueprints: requested through RLS (sales roles, visible clients); people can't write
  research results (insert policy requires an empty row; no update grant). The research stages write
  that one row with the server-only service client. `/api/cron/blueprints/[id]` requires
  CRON_SECRET. Web research instructions forbid client names/details in search queries; retrieved
  pages are treated as untrusted data (`tests/db/blueprints.test.ts`, `tests/unit/blueprints.test.ts`).
