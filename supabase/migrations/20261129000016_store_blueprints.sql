-- Shopify brain (owner decisions, 2026-11-29): store setup blueprints researched live by Claude
-- (Shopify's official sites + local providers, every recommendation cited), following Güfi's own
-- playbook. Blueprints feed proposals and turn into tasks.

-- ── Güfi's playbook (one per workspace) ─────────────────────────────────────

create table public.shopify_playbooks (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  content text not null default '' check (length(content) <= 20000),
  updated_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger shopify_playbooks_updated_at before update on public.shopify_playbooks for each row execute function private.set_updated_at();
create trigger shopify_playbooks_audit after insert or update on public.shopify_playbooks for each row execute function private.audit();

revoke all on table public.shopify_playbooks from anon, authenticated;
grant select, insert, update on public.shopify_playbooks to authenticated;
alter table public.shopify_playbooks enable row level security;
create policy "members read the playbook" on public.shopify_playbooks for select to authenticated
  using (private.has_org_role(organization_id));
create policy "admins and PMs write the playbook" on public.shopify_playbooks for insert to authenticated
  with check (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));
create policy "admins and PMs edit the playbook" on public.shopify_playbooks for update to authenticated
  using (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]))
  with check (private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[]));

-- ── Store blueprints ────────────────────────────────────────────────────────

create table public.store_blueprints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null,
  store_id uuid,
  brief jsonb not null,
  -- researching (stage 1: web research) → writing (stage 2: the blueprint) → ready | failed
  status text not null default 'researching' check (status in ('researching', 'writing', 'ready', 'failed')),
  research jsonb,                                -- stage 1 findings + the URLs actually retrieved
  content jsonb,
  sources jsonb not null default '[]'::jsonb,
  error text check (error is null or length(error) <= 1000),
  cost_microusd bigint,
  searches integer,
  duration_ms integer,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (organization_id, id),
  foreign key (organization_id, client_id) references public.clients (organization_id, id) on delete cascade,
  foreign key (organization_id, store_id) references public.client_stores (organization_id, id) on delete set null (store_id)
);
create index store_blueprints_client_idx on public.store_blueprints (organization_id, client_id, created_at desc);
create trigger store_blueprints_keep_org before update on public.store_blueprints for each row execute function private.keep_organization();
create trigger store_blueprints_audit after insert or delete on public.store_blueprints for each row execute function private.audit();

-- The roles that sell (and write proposals), for clients they can see.
create function private.can_blueprint(org uuid, client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, array['admin', 'project_manager', 'marketing']::public.org_role[])
     and private.can_see_client(org, client);
$$;
revoke all on function private.can_blueprint(uuid, uuid) from public;
grant execute on function private.can_blueprint(uuid, uuid) to authenticated;

revoke all on table public.store_blueprints from anon, authenticated;
grant select, insert, delete on public.store_blueprints to authenticated;
alter table public.store_blueprints enable row level security;
create policy "sales roles see blueprints" on public.store_blueprints for select to authenticated
  using (private.can_blueprint(organization_id, client_id));
-- People request a blueprint; only the server's research step fills in its content.
create policy "sales roles request blueprints" on public.store_blueprints for insert to authenticated
  with check (
    private.can_blueprint(organization_id, client_id)
    and created_by = (select auth.uid())
    and status = 'researching' and content is null and research is null and error is null and cost_microusd is null
    and sources = '[]'::jsonb and finished_at is null
  );
create policy "admins or the requester delete blueprints" on public.store_blueprints for delete to authenticated
  using (
    private.can_blueprint(organization_id, client_id)
    and (created_by = (select auth.uid()) or private.has_org_role(organization_id, array['admin']::public.org_role[]))
  );

-- Checklist items already turned into tasks (so "Create tasks" never duplicates).
create table public.store_blueprint_tasks (
  organization_id uuid not null,
  blueprint_id uuid not null,
  checklist_index integer not null check (checklist_index between 0 and 200),
  task_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (blueprint_id, checklist_index),
  foreign key (organization_id, blueprint_id) references public.store_blueprints (organization_id, id) on delete cascade,
  foreign key (organization_id, task_id) references public.tasks (organization_id, id) on delete cascade
);
revoke all on table public.store_blueprint_tasks from anon, authenticated;
grant select, insert on public.store_blueprint_tasks to authenticated;
alter table public.store_blueprint_tasks enable row level security;
create policy "see tasks made from visible blueprints" on public.store_blueprint_tasks for select to authenticated
  using (exists (select 1 from public.store_blueprints b where b.id = blueprint_id));
create policy "record tasks made from visible blueprints" on public.store_blueprint_tasks for insert to authenticated
  with check (exists (select 1 from public.store_blueprints b where b.id = blueprint_id));
