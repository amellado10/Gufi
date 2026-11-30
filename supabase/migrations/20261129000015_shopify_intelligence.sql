-- Shopify intelligence (AGENTS.md §5.9; owner decisions 2026-11-29): a daily job reads Shopify's
-- official changelogs, Claude analyses each update, matches it against client store profiles
-- (entered by hand for now) and drafts outreach for human review.
--
-- Public Shopify knowledge (updates, job runs) is global and read-only for members; only the
-- server job writes it (service key, server-only). Client store profiles, matches and briefings
-- belong to a workspace.

-- ── Public knowledge ────────────────────────────────────────────────────────

create table public.shopify_updates (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('merchant', 'developer')),
  url text not null unique check (url ~ '^https://(changelog\.shopify\.com|shopify\.dev)/' and length(url) <= 600),
  title text not null check (length(btrim(title)) between 1 and 500),
  published_at timestamptz not null,
  categories text[] not null default '{}',
  content text not null default '' check (length(content) <= 20000),
  content_hash text not null,
  retrieved_at timestamptz not null default now(),
  -- Claude's analysis (validated by the app before it's stored); null until analysed
  analysis jsonb,
  analysis_hash text,                          -- the content_hash that was analysed
  analyzed_at timestamptz,
  analysis_error text check (analysis_error is null or length(analysis_error) <= 500),
  urgency text check (urgency is null or urgency in ('critical', 'high', 'normal', 'low')),
  kind text check (kind is null or kind in ('feature', 'change', 'deprecation', 'breaking', 'security', 'fix')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shopify_updates_published_idx on public.shopify_updates (published_at desc);
create index shopify_updates_pending_idx on public.shopify_updates (published_at desc) where analysis_hash is distinct from content_hash;
create trigger shopify_updates_updated_at before update on public.shopify_updates for each row execute function private.set_updated_at();

create table public.job_runs (
  id bigint generated always as identity primary key,
  kind text not null check (kind ~ '^[a-z0-9_.-]{2,60}$'),
  status text not null default 'running' check (status in ('running', 'succeeded', 'partial', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  stats jsonb not null default '{}'::jsonb,
  error text check (error is null or length(error) <= 2000)
);
create index job_runs_kind_idx on public.job_runs (kind, started_at desc);

revoke all on table public.shopify_updates, public.job_runs from anon, authenticated;
grant select on public.shopify_updates, public.job_runs to authenticated;
alter table public.shopify_updates enable row level security;
alter table public.job_runs enable row level security;
create policy "members read Shopify updates" on public.shopify_updates for select to authenticated
  using (exists (select 1 from public.memberships m where m.user_id = (select auth.uid())));
create policy "members read job runs" on public.job_runs for select to authenticated
  using (exists (select 1 from public.memberships m where m.user_id = (select auth.uid())));

-- ── Client store profiles (hand-entered for now) ────────────────────────────

create table public.client_stores (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null,
  domain text not null check (domain = lower(domain) and domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$' and length(domain) <= 255),
  plan text not null default 'unknown' check (plan in ('basic', 'grow', 'advanced', 'plus', 'plus_trial', 'development', 'other', 'unknown')),
  markets text[] not null default '{}' check (array_length(markets, 1) is null or array_length(markets, 1) <= 60),
  business_model text not null default 'unknown' check (business_model in ('d2c', 'b2b', 'both', 'unknown')),
  storefront text not null default 'unknown' check (storefront in ('theme', 'headless', 'both', 'unknown')),
  theme_name text check (theme_name is null or length(theme_name) <= 120),
  apps text[] not null default '{}' check (array_length(apps, 1) is null or array_length(apps, 1) <= 80),
  api_version text check (api_version is null or api_version ~ '^(\d{4}-\d{2}|unstable)$'),
  custom_apps text check (custom_apps is null or length(custom_apps) <= 1000),
  goals text check (goals is null or length(goals) <= 2000),
  notes text check (notes is null or length(notes) <= 4000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, domain),
  foreign key (organization_id, client_id) references public.clients (organization_id, id) on delete cascade
);
create index client_stores_client_idx on public.client_stores (client_id);
create trigger client_stores_updated_at before update on public.client_stores for each row execute function private.set_updated_at();
create trigger client_stores_keep_org before update on public.client_stores for each row execute function private.keep_organization();
create trigger client_stores_audit after insert or update or delete on public.client_stores for each row execute function private.audit();

revoke all on table public.client_stores from anon, authenticated;
grant select, insert, update, delete on public.client_stores to authenticated;
alter table public.client_stores enable row level security;
create policy "see stores of visible clients" on public.client_stores for select to authenticated
  using (private.can_see_client(organization_id, client_id));
create policy "admins and PMs add stores" on public.client_stores for insert to authenticated
  with check (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));
create policy "admins and PMs change stores" on public.client_stores for update to authenticated
  using (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]))
  with check (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));
create policy "admins and PMs remove stores" on public.client_stores for delete to authenticated
  using (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));

-- ── Matches: an update that matters to a client store ───────────────────────

create table public.shopify_matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  update_id uuid not null references public.shopify_updates (id) on delete cascade,
  store_id uuid not null,
  relevance text not null check (relevance in ('high', 'medium', 'low')),
  reasons text not null check (length(reasons) <= 3000),
  opportunity text check (opportunity is null or length(opportunity) <= 3000),
  value_estimate text check (value_estimate is null or length(value_estimate) <= 500),
  effort_estimate text check (effort_estimate is null or length(effort_estimate) <= 500),
  estimate_cents bigint check (estimate_cents is null or estimate_cents >= 0),   -- estimated price, before tax (an estimate)
  outreach_es text check (outreach_es is null or length(outreach_es) <= 4000),
  outreach_en text check (outreach_en is null or length(outreach_en) <= 4000),
  status text not null default 'new' check (status in ('new', 'reviewing', 'proposed', 'dismissed', 'done')),
  task_id uuid,
  deal_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (update_id, store_id),
  foreign key (organization_id, store_id) references public.client_stores (organization_id, id) on delete cascade,
  foreign key (organization_id, task_id) references public.tasks (organization_id, id) on delete set null (task_id),
  foreign key (organization_id, deal_id) references public.opportunities (organization_id, id) on delete set null (deal_id)
);
create index shopify_matches_org_idx on public.shopify_matches (organization_id, status, created_at desc);
create trigger shopify_matches_updated_at before update on public.shopify_matches for each row execute function private.set_updated_at();
create trigger shopify_matches_keep_org before update on public.shopify_matches for each row execute function private.keep_organization();

revoke all on table public.shopify_matches from anon, authenticated;
grant select on public.shopify_matches to authenticated;
grant update (status, task_id, deal_id) on public.shopify_matches to authenticated;
alter table public.shopify_matches enable row level security;
create policy "admins and PMs see matches" on public.shopify_matches for select to authenticated
  using (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));
create policy "admins and PMs work matches" on public.shopify_matches for update to authenticated
  using (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]))
  with check (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));

-- Which updates the job has already checked against a workspace's stores (so an update with no
-- matches isn't sent to Claude again every day). Written by the job only.
create table public.shopify_reviews (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  update_id uuid not null references public.shopify_updates (id) on delete cascade,
  reviewed_at timestamptz not null default now(),
  stores_checked integer not null default 0,
  matches integer not null default 0,
  primary key (organization_id, update_id)
);
revoke all on table public.shopify_reviews from anon, authenticated;
grant select on public.shopify_reviews to authenticated;
alter table public.shopify_reviews enable row level security;
create policy "admins and PMs see reviews" on public.shopify_reviews for select to authenticated
  using (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));

-- ── Weekly briefing (public update highlights only; no client names or estimates) ──

create table public.shopify_briefings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  content jsonb not null,
  created_at timestamptz not null default now(),
  unique (organization_id, week_start)
);

revoke all on table public.shopify_briefings from anon, authenticated;
grant select on public.shopify_briefings to authenticated;
alter table public.shopify_briefings enable row level security;
create policy "members read briefings" on public.shopify_briefings for select to authenticated
  using (private.has_org_role(organization_id));
