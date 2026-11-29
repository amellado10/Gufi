-- Invoices (owner decisions, 2026-11-29):
--   * Official tax invoices (DGI / factura electrónica) come from another system; a Güfi OS invoice
--     is what the client sees and pays against, and can record the official fiscal number.
--   * Invoices and payments drive each project's collected / outstanding from now on; the amounts
--     already recorded become each project's opening balance.
--   * Clients get a secure link (view / print to PDF); sending happens from the person's own email
--     or WhatsApp.
--   * Sources: proposal payment schedules, manual invoices, monthly retainers (drafts only).
-- Money is integer cents; totals are computed here, never trusted from the browser. Issued
-- invoices are locked; mistakes are voided (with a reason), never edited or deleted.
-- Only admins and finance can see or change invoices.

-- ── Workspace invoice details ───────────────────────────────────────────────

alter table public.organizations
  add column legal_name text check (legal_name is null or length(legal_name) <= 200),
  add column tax_id text check (tax_id is null or length(tax_id) <= 60),
  add column address text check (address is null or length(address) <= 500),
  add column payment_instructions text check (payment_instructions is null or length(payment_instructions) <= 2000);
grant update (legal_name, tax_id, address, payment_instructions) on public.organizations to authenticated;

-- ── Types ───────────────────────────────────────────────────────────────────

create type public.invoice_status as enum ('draft', 'issued', 'void');
create type public.payment_method as enum ('transfer', 'yappy', 'card', 'cash', 'check', 'other');

-- ── Retainers ───────────────────────────────────────────────────────────────

create table public.retainers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  client_id uuid not null,
  project_id uuid,
  title text not null check (length(btrim(title)) between 1 and 200),          -- line description
  amount_cents bigint not null check (amount_cents > 0),                          -- per month, before tax
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  tax_rate_bps integer not null default 700 check (tax_rate_bps between 0 and 10000),
  language text not null default 'es' check (language in ('es', 'en')),
  day_of_month integer not null default 1 check (day_of_month between 1 and 28),
  due_days integer not null default 15 check (due_days between 0 and 120),
  starts_on date not null,
  ends_on date,
  active boolean not null default true,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  check (ends_on is null or ends_on >= starts_on),
  foreign key (organization_id, client_id) references public.clients (organization_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete set null (project_id)
);

-- ── Invoices ────────────────────────────────────────────────────────────────

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  number integer check (number is null or number > 0),     -- assigned when issued: INV-0001
  status public.invoice_status not null default 'draft',
  client_id uuid not null,
  project_id uuid,
  proposal_id uuid,
  proposal_milestone_id uuid references public.proposal_payment_milestones (id) on delete set null,
  retainer_id uuid,
  period_start date check (period_start is null or extract(day from period_start) = 1),
  language text not null default 'es' check (language in ('es', 'en')),
  currency char(3) not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  tax_rate_bps integer not null default 700 check (tax_rate_bps between 0 and 10000),
  subtotal_cents bigint not null default 0,
  tax_cents bigint not null default 0,
  total_cents bigint not null default 0,
  paid_cents bigint not null default 0,
  issue_date date,
  due_date date,
  client_note text check (client_note is null or length(client_note) <= 4000),
  internal_note text check (internal_note is null or length(internal_note) <= 4000),
  fiscal_number text check (fiscal_number is null or length(btrim(fiscal_number)) between 1 and 80),
  fiscal_date date,
  public_token text unique check (public_token is null or length(public_token) >= 32),
  link_revoked_at timestamptz,
  sent_at timestamptz,
  first_viewed_at timestamptz,
  void_reason text check (void_reason is null or length(btrim(void_reason)) between 3 and 500),
  voided_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  unique (proposal_milestone_id),
  unique (retainer_id, period_start),
  check (due_date is null or issue_date is null or due_date >= issue_date),
  check (status = 'draft' or (number is not null and issue_date is not null and due_date is not null and public_token is not null)),
  check ((status = 'void') = (voided_at is not null and void_reason is not null)),
  -- no action (checked at the end of the statement): clients / projects with invoices can't be deleted
  foreign key (organization_id, client_id) references public.clients (organization_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id),
  foreign key (organization_id, proposal_id) references public.proposals (organization_id, id) on delete set null (proposal_id),
  foreign key (organization_id, retainer_id) references public.retainers (organization_id, id) on delete set null (retainer_id)
);
create index invoices_org_status_idx on public.invoices (organization_id, status, due_date);
create index invoices_project_idx on public.invoices (project_id) where project_id is not null;
create index invoices_client_idx on public.invoices (client_id);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  position integer not null,
  description text not null check (length(btrim(description)) between 1 and 500),
  quantity_hundredths integer not null default 100 check (quantity_hundredths > 0 and quantity_hundredths <= 100000000),
  unit_price_cents bigint not null check (unit_price_cents >= 0),
  line_total_cents bigint generated always as ((unit_price_cents * quantity_hundredths + 50) / 100) stored,
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete cascade
);
create index invoice_items_invoice_idx on public.invoice_items (invoice_id, position);

create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  invoice_id uuid not null,
  paid_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  method public.payment_method not null default 'transfer',
  reference text check (reference is null or length(reference) <= 120),
  note text check (note is null or length(note) <= 1000),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, invoice_id) references public.invoices (organization_id, id) on delete cascade
);
create index invoice_payments_invoice_idx on public.invoice_payments (invoice_id);

-- ── Totals and locking ──────────────────────────────────────────────────────

-- Totals and paid amount are always recomputed from the items and payments (never trusted).
create function private.invoice_compute() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    select coalesce(sum(line_total_cents), 0) into new.subtotal_cents from public.invoice_items where invoice_id = new.id;
    select coalesce(sum(amount_cents), 0) into new.paid_cents from public.invoice_payments where invoice_id = new.id;
  else
    new.subtotal_cents := 0;
    new.paid_cents := 0;
  end if;
  new.tax_cents := (new.subtotal_cents * new.tax_rate_bps + 5000) / 10000;
  new.total_cents := new.subtotal_cents + new.tax_cents;
  return new;
end;
$$;

-- Issued invoices are locked. Only the fiscal number, internal note, link / sent / viewed tracking
-- and voiding can change. A draft becomes issued only through issue_invoice().
create function private.invoice_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' or new.number is not null or new.public_token is not null or new.voided_at is not null then
      raise exception 'New invoices start as drafts.' using errcode = '23514';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    -- the whole workspace is being deleted
    if not exists (select 1 from public.organizations where id = old.organization_id) then
      return old;
    end if;
    if old.status <> 'draft' then
      raise exception 'Issued invoices can''t be deleted. Void it instead.' using errcode = '23514';
    end if;
    return old;
  end if;
  if old.status = 'draft' and new.status <> 'draft' and coalesce(current_setting('gufi.issuing_invoice', true), '') <> new.id::text then
    raise exception 'Use “Issue invoice” to issue a draft.' using errcode = '23514';
  end if;
  if old.status = 'draft' and new.number is distinct from old.number and coalesce(current_setting('gufi.issuing_invoice', true), '') <> new.id::text then
    raise exception 'Invoice numbers are assigned when the invoice is issued.' using errcode = '23514';
  end if;
  if old.status <> 'draft' then
    if new.number is distinct from old.number or new.client_id is distinct from old.client_id or new.project_id is distinct from old.project_id
       or new.language is distinct from old.language or new.currency is distinct from old.currency or new.tax_rate_bps is distinct from old.tax_rate_bps
       or new.issue_date is distinct from old.issue_date or new.due_date is distinct from old.due_date or new.client_note is distinct from old.client_note
       or new.subtotal_cents is distinct from old.subtotal_cents or new.public_token is distinct from old.public_token
       or new.retainer_id is distinct from old.retainer_id or new.period_start is distinct from old.period_start then
      raise exception 'This invoice was issued and can''t be changed. Void it and create a new one.' using errcode = '23514';
    end if;
    if old.status = 'void' and new.status <> 'void' then
      raise exception 'A void invoice stays void.' using errcode = '23514';
    end if;
    if new.status = 'draft' then
      raise exception 'An issued invoice can''t go back to draft.' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger invoices_compute before insert or update on public.invoices for each row execute function private.invoice_compute();
create trigger invoices_guard before insert or update or delete on public.invoices for each row execute function private.invoice_guard();
create trigger invoices_updated_at before update on public.invoices for each row execute function private.set_updated_at();
create trigger invoices_keep_org before update on public.invoices for each row execute function private.keep_organization();
create trigger invoices_audit after insert or update or delete on public.invoices for each row execute function private.audit();

-- A project on an invoice must belong to the invoice's client.
create function private.check_invoice_project() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.project_id is not null and not exists (select 1 from public.projects where id = new.project_id and client_id = new.client_id) then
    raise exception 'That project belongs to another client.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger invoices_project_client before insert or update of project_id, client_id on public.invoices for each row execute function private.check_invoice_project();
create trigger retainers_project_client before insert or update of project_id, client_id on public.retainers for each row execute function private.check_invoice_project();

-- Items only change on drafts; any change refreshes the invoice totals.
create function private.invoice_items_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  inv uuid := coalesce(new.invoice_id, old.invoice_id);
  st public.invoice_status;
begin
  select status into st from public.invoices where id = inv;
  if st is null then
    return coalesce(new, old);  -- invoice being deleted
  end if;
  if st <> 'draft' then
    raise exception 'This invoice was issued and its lines can''t be changed.' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and new.invoice_id <> old.invoice_id then
    raise exception 'Lines can''t move between invoices.' using errcode = '23514';
  end if;
  update public.invoices set updated_at = now() where id = inv;
  return coalesce(new, old);
end;
$$;
create trigger invoice_items_changed after insert or update or delete on public.invoice_items for each row execute function private.invoice_items_changed();

-- Payments: only on issued invoices, never more than what's still owed; they update the invoice
-- and the project's money.
create function private.invoice_payment_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices where id = new.invoice_id for update;
  if inv.status <> 'issued' then
    raise exception 'Payments can only be recorded on issued invoices.' using errcode = '23514';
  end if;
  if inv.paid_cents + new.amount_cents > inv.total_cents then
    raise exception 'That''s more than the % still owed on this invoice.', to_char((inv.total_cents - inv.paid_cents) / 100.0, 'FM999,999,990.00') using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger invoice_payments_check before insert on public.invoice_payments for each row execute function private.invoice_payment_check();

create function private.invoice_payment_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  inv uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  if exists (select 1 from public.invoices where id = inv) then
    update public.invoices set updated_at = now() where id = inv;
  end if;
  return coalesce(new, old);
end;
$$;
create trigger invoice_payments_changed after insert or delete on public.invoice_payments for each row execute function private.invoice_payment_changed();
create trigger invoice_payments_audit after insert or delete on public.invoice_payments for each row execute function private.audit();
create trigger invoice_items_audit after insert or update or delete on public.invoice_items for each row execute function private.audit();
create trigger retainers_updated_at before update on public.retainers for each row execute function private.set_updated_at();
create trigger retainers_keep_org before update on public.retainers for each row execute function private.keep_organization();
create trigger retainers_audit after insert or update or delete on public.retainers for each row execute function private.audit();

-- ── Project money follows invoices ──────────────────────────────────────────
-- The amounts recorded so far become the opening balance; collected = opening + payments on the
-- project's non-void invoices; outstanding follows the same formula as before.

alter table public.project_finances
  add column opening_collected_cents bigint check (opening_collected_cents is null or opening_collected_cents >= 0),
  add column opening_outstanding_cents bigint check (opening_outstanding_cents is null or opening_outstanding_cents >= 0),
  add column invoiced_cents bigint not null default 0;  -- issued (non-void) invoices, incl. tax
update public.project_finances set opening_collected_cents = collected_cents, opening_outstanding_cents = outstanding_cents;

create function private.project_money_compute() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  paid bigint;
begin
  -- Callers that still write collected / outstanding directly set the opening balance.
  if tg_op = 'INSERT' then
    new.opening_collected_cents := coalesce(new.opening_collected_cents, new.collected_cents);
    new.opening_outstanding_cents := coalesce(new.opening_outstanding_cents, new.outstanding_cents);
  else
    if new.opening_collected_cents is not distinct from old.opening_collected_cents and new.collected_cents is distinct from old.collected_cents then
      new.opening_collected_cents := new.collected_cents;
    end if;
    if new.opening_outstanding_cents is not distinct from old.opening_outstanding_cents and new.outstanding_cents is distinct from old.outstanding_cents then
      new.opening_outstanding_cents := new.outstanding_cents;
    end if;
  end if;
  select coalesce(sum(pay.amount_cents), 0) into paid
  from public.invoice_payments pay join public.invoices i on i.id = pay.invoice_id
  where i.project_id = new.project_id and i.status = 'issued';
  select coalesce(sum(total_cents), 0) into new.invoiced_cents from public.invoices where project_id = new.project_id and status = 'issued';
  new.collected_cents := case when new.opening_collected_cents is null and paid = 0 then null else coalesce(new.opening_collected_cents, 0) + paid end;
  if new.tax_rate_bps is not null and new.collected_cents is not null then
    new.outstanding_cents := greatest(new.contract_cents + (new.contract_cents * new.tax_rate_bps + 5000) / 10000 - new.collected_cents, 0);
  else
    new.outstanding_cents := greatest(coalesce(new.opening_outstanding_cents, 0) - paid, 0);
  end if;
  return new;
end;
$$;
create trigger project_finances_money before insert or update on public.project_finances for each row execute function private.project_money_compute();

-- Refresh a project's money when its invoices or payments change.
create function private.refresh_project_money() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  proj uuid;
  projects uuid[];
begin
  if tg_table_name = 'invoices' then
    projects := array_remove(array[new.project_id, case when tg_op = 'UPDATE' then old.project_id end], null);
  else
    select array_agg(i.project_id) into projects from public.invoices i where i.id = coalesce(new.invoice_id, old.invoice_id) and i.project_id is not null;
  end if;
  foreach proj in array coalesce(projects, '{}') loop
    update public.project_finances set updated_at = now() where project_id = proj;
  end loop;
  return coalesce(new, old);
end;
$$;
create trigger invoices_project_money after update of status, project_id on public.invoices for each row execute function private.refresh_project_money();
create trigger invoice_payments_project_money after insert or delete on public.invoice_payments for each row execute function private.refresh_project_money();

-- ── Actions ─────────────────────────────────────────────────────────────────

create function private.can_invoice(org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, array['admin', 'finance']::public.org_role[]);
$$;
revoke all on function private.can_invoice(uuid) from public;
grant execute on function private.can_invoice(uuid) to authenticated;

-- Issue a draft: lock it, give it the next number (gap-free per workspace), set dates and its
-- client link. Returns the number.
create function public.issue_invoice(p_invoice uuid, p_issue_date date default null, p_due_date date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  today date;
  next_number integer;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if inv.id is null or not private.can_invoice(inv.organization_id) then
    raise exception 'Only admins and finance can issue invoices.' using errcode = '42501';
  end if;
  if inv.status <> 'draft' then
    raise exception 'This invoice was already issued.' using errcode = '23514';
  end if;
  if inv.total_cents <= 0 then
    raise exception 'Add at least one line with an amount before issuing.' using errcode = '23514';
  end if;
  select (now() at time zone o.timezone)::date into today from public.organizations o where o.id = inv.organization_id for update; -- serializes numbering
  select coalesce(max(number), 0) + 1 into next_number from public.invoices where organization_id = inv.organization_id;
  perform set_config('gufi.issuing_invoice', inv.id::text, true);
  update public.invoices set
    status = 'issued',
    number = next_number,
    issue_date = coalesce(p_issue_date, issue_date, today),
    due_date = coalesce(p_due_date, due_date, coalesce(p_issue_date, issue_date, today)),
    public_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  where id = inv.id;
  perform set_config('gufi.issuing_invoice', '', true);
  return next_number;
end;
$$;

create function public.void_invoice(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if inv.id is null or not private.can_invoice(inv.organization_id) then
    raise exception 'Only admins and finance can void invoices.' using errcode = '42501';
  end if;
  if inv.status <> 'issued' then
    raise exception 'Only issued invoices can be voided (delete drafts instead).' using errcode = '23514';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Say why the invoice is void.' using errcode = '23514';
  end if;
  update public.invoices set status = 'void', voided_at = now(), void_reason = btrim(p_reason) where id = inv.id;
end;
$$;

-- Draft invoices from an accepted proposal's payment schedule: one per milestone, ever. The
-- milestone amounts split the accepted subtotal (incl. chosen optional items) exactly; each
-- invoice adds the proposal's tax rate. Returns how many drafts were created.
create function public.create_schedule_invoices(p_proposal uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  p public.proposals;
  r public.proposal_responses;
  v public.proposal_versions;
  m record;
  total_bps integer;
  used bigint := 0;
  amount bigint;
  idx integer := 0;
  n integer;
  created integer := 0;
  inv uuid;
begin
  select * into p from public.proposals where id = p_proposal;
  if p.id is null or not private.can_invoice(p.organization_id) then
    raise exception 'Only admins and finance can create invoices.' using errcode = '42501';
  end if;
  select resp.* into r from public.proposal_responses resp join public.proposal_versions pv on pv.id = resp.version_id
  where pv.proposal_id = p.id and resp.decision = 'accepted' order by resp.responded_at desc limit 1;
  if r.id is null then
    raise exception 'This proposal hasn''t been accepted.' using errcode = '23514';
  end if;
  select * into v from public.proposal_versions where id = r.version_id;
  select coalesce(sum(percent_bps), 0), count(*) into total_bps, n from public.proposal_payment_milestones where version_id = v.id;
  if n = 0 then
    raise exception 'This proposal has no payment schedule.' using errcode = '23514';
  end if;
  for m in select * from public.proposal_payment_milestones where version_id = v.id order by position loop
    idx := idx + 1;
    amount := case when idx = n and total_bps = 10000 then r.subtotal_cents - used else (r.subtotal_cents * m.percent_bps + 5000) / 10000 end;
    used := used + amount;
    insert into public.invoices (organization_id, client_id, project_id, proposal_id, proposal_milestone_id, language, currency, tax_rate_bps)
    values (p.organization_id, p.client_id, p.project_id, p.id, m.id, p.language, v.currency, v.tax_rate_bps)
    on conflict (proposal_milestone_id) do nothing
    returning id into inv;
    if inv is not null then
      insert into public.invoice_items (organization_id, invoice_id, position, description, quantity_hundredths, unit_price_cents)
      values (p.organization_id, inv, 1,
              format('%s%% %s · %s (P-%s)', trim_scale(m.percent_bps / 100.0)::text, m.label, p.title, lpad(p.number::text, 4, '0'))
              || case when m.due is not null then ' · ' || m.due else '' end,
              100, amount);
      created := created + 1;
    end if;
    inv := null;
  end loop;
  return created;
end;
$$;

-- Monthly retainer drafts that are due (this month, plus missed months; at most 3 per retainer).
create function public.generate_retainer_invoices(p_org uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  today date;
  ret public.retainers;
  period date;
  bill_on date;
  inv uuid;
  created integer := 0;
  months_es text[] := array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  months_en text[] := array['January','February','March','April','May','June','July','August','September','October','November','December'];
begin
  if not private.can_invoice(p_org) then
    raise exception 'Only admins and finance can create invoices.' using errcode = '42501';
  end if;
  select (now() at time zone timezone)::date into today from public.organizations where id = p_org;
  for ret in select * from public.retainers where organization_id = p_org and active and starts_on <= today loop
    period := greatest(date_trunc('month', ret.starts_on)::date, (date_trunc('month', today) - interval '2 months')::date);
    while period <= date_trunc('month', today)::date loop
      bill_on := period + (ret.day_of_month - 1);
      if bill_on <= today and bill_on >= ret.starts_on and (ret.ends_on is null or bill_on <= ret.ends_on) then
        insert into public.invoices (organization_id, client_id, project_id, retainer_id, period_start, language, currency, tax_rate_bps, issue_date, due_date, created_by)
        values (ret.organization_id, ret.client_id, ret.project_id, ret.id, period, ret.language, ret.currency, ret.tax_rate_bps, bill_on, bill_on + ret.due_days, null)
        on conflict (retainer_id, period_start) do nothing
        returning id into inv;
        if inv is not null then
          insert into public.invoice_items (organization_id, invoice_id, position, description, quantity_hundredths, unit_price_cents)
          values (ret.organization_id, inv, 1,
                  ret.title || ' · ' || case when ret.language = 'es' then months_es[extract(month from period)::int] else months_en[extract(month from period)::int] end
                  || ' ' || extract(year from period)::int,
                  100, ret.amount_cents);
          created := created + 1;
        end if;
        inv := null;
      end if;
      period := (period + interval '1 month')::date;
    end loop;
  end loop;
  return created;
end;
$$;

-- ── Client link (no login): public fields only ──────────────────────────────

create function public.get_shared_invoice(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'number', i.number,
    'status', i.status,
    'language', i.language,
    'currency', i.currency,
    'tax_rate_bps', i.tax_rate_bps,
    'subtotal_cents', i.subtotal_cents,
    'tax_cents', i.tax_cents,
    'total_cents', i.total_cents,
    'paid_cents', i.paid_cents,
    'issue_date', i.issue_date,
    'due_date', i.due_date,
    'client_note', i.client_note,
    'fiscal_number', i.fiscal_number,
    'fiscal_date', i.fiscal_date,
    'voided_at', i.voided_at,
    'client', jsonb_build_object('name', c.name, 'legal_name', c.legal_name),
    'organization', jsonb_build_object('name', o.name, 'legal_name', o.legal_name, 'tax_id', o.tax_id, 'address', o.address,
                                       'payment_instructions', o.payment_instructions),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('description', it.description, 'quantity_hundredths', it.quantity_hundredths,
                                          'unit_price_cents', it.unit_price_cents, 'line_total_cents', it.line_total_cents) order by it.position)
      from public.invoice_items it where it.invoice_id = i.id), '[]'::jsonb)
  )
  from public.invoices i
  join public.clients c on c.id = i.client_id
  join public.organizations o on o.id = i.organization_id
  where i.public_token = p_token and length(p_token) between 32 and 128
    and i.link_revoked_at is null and i.status in ('issued', 'void');
$$;

create function public.mark_shared_invoice_viewed(p_token text) returns void
language sql security definer set search_path = '' as $$
  update public.invoices set first_viewed_at = now()
  where public_token = p_token and length(p_token) between 32 and 128 and link_revoked_at is null
    and status in ('issued', 'void') and first_viewed_at is null;
$$;

revoke all on function public.issue_invoice(uuid, date, date), public.void_invoice(uuid, text), public.create_schedule_invoices(uuid),
  public.generate_retainer_invoices(uuid) from public, anon;
grant execute on function public.issue_invoice(uuid, date, date), public.void_invoice(uuid, text), public.create_schedule_invoices(uuid),
  public.generate_retainer_invoices(uuid) to authenticated;
revoke all on function public.get_shared_invoice(text), public.mark_shared_invoice_viewed(text) from public;
grant execute on function public.get_shared_invoice(text), public.mark_shared_invoice_viewed(text) to anon, authenticated;

-- ── Access: admins and finance only ─────────────────────────────────────────

revoke all on table public.invoices, public.invoice_items, public.invoice_payments, public.retainers from anon, authenticated;
grant select, insert, update, delete on public.invoice_items, public.retainers to authenticated;
grant select, insert, delete on public.invoices to authenticated;
-- Totals, number, status, token and void are set by the database / the functions above, never directly.
grant update (client_id, project_id, language, currency, tax_rate_bps, issue_date, due_date, client_note, internal_note,
              fiscal_number, fiscal_date, link_revoked_at, sent_at) on public.invoices to authenticated;
grant select, insert, delete on public.invoice_payments to authenticated;

alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.retainers enable row level security;

create policy "finance roles manage invoices" on public.invoices for all to authenticated
  using (private.can_invoice(organization_id)) with check (private.can_invoice(organization_id));
create policy "finance roles manage invoice lines" on public.invoice_items for all to authenticated
  using (private.can_invoice(organization_id)) with check (private.can_invoice(organization_id));
create policy "finance roles read payments" on public.invoice_payments for select to authenticated
  using (private.can_invoice(organization_id));
create policy "finance roles record payments" on public.invoice_payments for insert to authenticated
  with check (private.can_invoice(organization_id) and created_by = (select auth.uid()));
create policy "finance roles remove payments" on public.invoice_payments for delete to authenticated
  using (private.can_invoice(organization_id));
create policy "finance roles manage retainers" on public.retainers for all to authenticated
  using (private.can_invoice(organization_id)) with check (private.can_invoice(organization_id));
