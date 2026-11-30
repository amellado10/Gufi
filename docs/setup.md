# Setup

Güfi OS runs on **Supabase** (database + login), **Vercel** (hosting) and **GitHub** (code).
Nothing below has been done yet: each step needs someone with access to those accounts.

## 1. Supabase project

1. Create a project (or use an existing **non-production** one for development).
2. **Project Settings → API**: copy the project URL and the **publishable** key into `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=...
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
   ```
3. Copy the **secret** key into `.env.local` as `SUPABASE_SECRET_KEY`. It is used only by the
   admin scripts in `scripts/` on your machine. Never add it to Vercel with a `NEXT_PUBLIC_` prefix,
   and never import it from `src/`.
4. Apply the database migration:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npm run db:push          # applies supabase/migrations/*
   npm run db:types         # regenerates src/types/database.ts from the real schema
   ```
   (Or paste `supabase/migrations/20261127000001_foundation.sql` into the SQL editor once.)

## 2. Supabase Auth settings

- **Authentication → Sign In / Providers → Email**: enabled. **Allow new users to sign up: OFF**
  (invitation only; the app also never creates users on sign-in).
- **Authentication → URL Configuration**: Site URL = `https://os.gufi.io` (production).
  Redirect URLs: `https://os.gufi.io/**` and `http://localhost:3000/**`.
- **Authentication → Email Templates**: the app accepts Supabase's default links too (tokens in
  the URL fragment are finished in the browser on `/sign-in`; `?code=` links on `/auth/confirm`),
  so the defaults work. Recommended anyway, because the link is then verified on the server at
  `/auth/confirm`:

  | Template | Link |
  | --- | --- |
  | Invite user | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite` |
  | Magic link | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=magiclink` |
  | Reset password | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery` |
  | Change email | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change` |

- Supabase's built-in email sender is rate-limited. Before inviting the team, set up custom SMTP
  (e.g. Resend) under **Authentication → SMTP**.

## 3. Create the workspace and the first admin

```bash
npm run bootstrap -- --name "Güfi" --slug gufi --timezone America/Puerto_Rico --currency USD \
  --admin you@gufi.io --admin-name "Your Name"
```

The admin gets an invitation email, chooses a password and lands on the Overview.
Invite more people (or change someone's role):

```bash
npm run invite -- --org gufi --email designer@gufi.io --role team --name "Name" --title "Designer"
```

### Invite by link (no email)

Until custom SMTP is set up, Supabase's built-in sender only reaches your Supabase team and a few
emails per hour. Instead, print a personal link and send it yourself (WhatsApp, Slack…):

```bash
npm run invite -- --org gufi --email person@gufi.io --role admin --name "Name" --link [--link-partner]
```

- The link opens `https://os.gufi.io/auth/accept`, a "Join Güfi OS" page. Nothing is used up until
  the person presses the button, so WhatsApp previews and link scanners can't spend it.
- It expires per Supabase's email link expiry (Authentication → Email, default 1 hour), so send it
  right away. Re-run the same command for a fresh link (someone who already has an account gets a
  "set your password" link instead).
- `--link-partner` links the person's partner record (same email) to the new account.
- `--site` overrides the app URL in links (default `https://os.gufi.io`).

Roles: `admin`, `project_manager`, `team` (design & development), `finance`, `marketing`.
See [security.md](security.md) for what each can see.

## 4. GitHub

Repository: **https://github.com/amellado10/Gufi** (branch `main`). The remote URL includes the
`amellado10` user (`https://amellado10@github.com/amellado10/Gufi.git`) so git picks that
account's saved credential rather than another GitHub login on the same Mac.

## 5. Vercel

1. The Vercel project **`gufi`** (team Fast Media Group) is connected to the repository and serves
   **https://os.gufi.io** (also `gufi-gamma.vercel.app`); every push to `main` deploys to production, other branches get preview URLs. `vercel.json` sets the
   framework to Next.js and `package.json` pins Node 24.
   (`gufi-pty` was also connected to the same repo; disconnect it so pushes don't deploy twice.)
2. **Settings → Environment Variables** for Preview and Production:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`.
   Do **not** add `SUPABASE_SECRET_KEY`: the deployed app doesn't need it.
   `NEXT_PUBLIC_*` values are baked in at build time, so redeploy after changing them.
3. Use a separate Supabase project for Preview deployments if you want to keep test data
   out of production.

Without the Supabase variables, every page redirects to `/setup`, which explains what's missing.

## 6. Google Calendar (read-only, optional)

Each person can show their own Google Calendar on `/calendar` (only they see it; Güfi OS can't
change it). One-time setup in https://console.cloud.google.com, signed in with a gufi.io account:

1. Create a project ("Güfi OS") and enable the **Google Calendar API**.
2. **Google Auth Platform → Branding/Audience**: app name "Güfi OS", audience **Internal** (only
   gufi.io accounts; no Google verification needed).
3. **Clients → Create client** → *Web application*. Authorized redirect URIs:
   `https://os.gufi.io/api/integrations/google/callback` and
   `http://localhost:3000/api/integrations/google/callback`.
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env.local` and in Vercel (Production),
   plus `GOOGLE_TOKEN_KEY` (32 random bytes, base64; command in `.env.example`). All three are
   server-only. Changing `GOOGLE_TOKEN_KEY` later disconnects everyone (they reconnect).

Without these variables the calendar still works; the Google card says "not set up yet".

## Checks

```bash
npm test          # RLS + unit tests (no Docker or Supabase needed)
npm run lint
npm run typecheck
npm run build
```
