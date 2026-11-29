-- 1) Keep the 15% commission in sync with the deal. When "Brought in by" changes on a deal that
--    already has a project (or the project is linked later), the project's commission follows:
--    a partner gets the fixed 15%; Güfi / none / not set → no commission line (Güfi keeps it).
-- 2) Manual expenses per project (software, contractors, ads…), for project profitability.

-- ── 1. Commission sync ──────────────────────────────────────────────────────

create function private.sync_deal_commission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.won_project_id is null then
    return new;
  end if;
  delete from public.project_splits where project_id = new.won_project_id and role = 'origination';
  if new.brought_by_kind = 'partner' and new.brought_by_partner_id is not null then
    insert into public.project_splits (organization_id, project_id, partner_id, role, percent_bps)
    values (new.organization_id, new.won_project_id, new.brought_by_partner_id, 'origination', 1500);
  end if;
  return new;
end;
$$;

create trigger opportunities_sync_commission
  after update of brought_by_kind, brought_by_partner_id, won_project_id on public.opportunities
  for each row
  when (
    old.brought_by_kind is distinct from new.brought_by_kind
    or old.brought_by_partner_id is distinct from new.brought_by_partner_id
    or old.won_project_id is distinct from new.won_project_id
  )
  execute function private.sync_deal_commission();

-- Backfill: won deals whose partner was set after the project was created.
insert into public.project_splits (organization_id, project_id, partner_id, role, percent_bps)
select o.organization_id, o.won_project_id, o.brought_by_partner_id, 'origination', 1500
from public.opportunities o
where o.won_project_id is not null
  and o.brought_by_kind = 'partner'
  and o.brought_by_partner_id is not null
  and not exists (select 1 from public.project_splits s where s.project_id = o.won_project_id and s.role = 'origination');

-- ── 2. Project expenses ─────────────────────────────────────────────────────

create type public.expense_category as enum ('software', 'contractor', 'advertising', 'hosting', 'assets', 'travel', 'other');

create table public.project_expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  spent_on date not null,
  description text not null check (length(btrim(description)) between 1 and 300),
  vendor text check (vendor is null or length(vendor) <= 160),
  category public.expense_category not null default 'other',
  amount_cents bigint not null check (amount_cents > 0),          -- what was paid, incl. any tax
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  notes text check (notes is null or length(notes) <= 2000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade
);
create index project_expenses_project_idx on public.project_expenses (project_id, spent_on desc);

create trigger project_expenses_updated_at before update on public.project_expenses for each row execute function private.set_updated_at();
create trigger project_expenses_keep_org before update on public.project_expenses for each row execute function private.keep_organization();
create trigger project_expenses_audit after insert or update or delete on public.project_expenses for each row execute function private.audit();

revoke all on table public.project_expenses from anon, authenticated;
grant select, insert, update, delete on public.project_expenses to authenticated;
alter table public.project_expenses enable row level security;

create policy "finance roles read project expenses" on public.project_expenses for select to authenticated
  using (private.has_org_role(organization_id, array['admin', 'finance', 'project_manager']::public.org_role[]));
create policy "finance roles add project expenses" on public.project_expenses for insert to authenticated
  with check (
    private.has_org_role(organization_id, array['admin', 'finance', 'project_manager']::public.org_role[])
    and created_by = (select auth.uid())
  );
create policy "finance roles edit project expenses" on public.project_expenses for update to authenticated
  using (private.has_org_role(organization_id, array['admin', 'finance', 'project_manager']::public.org_role[]))
  with check (private.has_org_role(organization_id, array['admin', 'finance', 'project_manager']::public.org_role[]));
create policy "admins, finance or the author delete expenses" on public.project_expenses for delete to authenticated
  using (
    private.has_org_role(organization_id, array['admin', 'finance']::public.org_role[])
    or (created_by = (select auth.uid()) and private.has_org_role(organization_id, array['project_manager']::public.org_role[]))
  );
