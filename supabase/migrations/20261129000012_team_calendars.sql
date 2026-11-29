-- Team calendars: Google calendars an admin adds for the whole workspace (e.g. daniel@gufi.io),
-- read through that admin's own read-only Google connection. Owner decision (2026-11-29): the
-- team sees full details of these calendars (Google's private/confidential events are never
-- shown). Events are read live on the server and never stored.

create table public.team_calendars (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  -- whose Google access is used to read it; removing that connection removes the calendar
  connection_user_id uuid not null references public.calendar_connections (user_id) on delete cascade,
  calendar_id text not null check (length(calendar_id) <= 320 and calendar_id ~ '^[^\s@]+@[^\s@]+$' and calendar_id = lower(calendar_id)),
  label text not null check (length(btrim(label)) between 1 and 80),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, calendar_id),
  -- the person whose access is used must belong to the workspace
  foreign key (organization_id, connection_user_id) references public.memberships (organization_id, user_id) on delete cascade
);

create trigger team_calendars_updated_at before update on public.team_calendars for each row execute function private.set_updated_at();
create trigger team_calendars_audit after insert or update or delete on public.team_calendars for each row execute function private.audit();

revoke all on table public.team_calendars from anon, authenticated;
grant select, insert, delete on public.team_calendars to authenticated;
alter table public.team_calendars enable row level security;

create policy "members see team calendars" on public.team_calendars for select to authenticated
  using (private.has_org_role(organization_id));
create policy "admins add team calendars with their own connection" on public.team_calendars for insert to authenticated
  with check (
    private.has_org_role(organization_id, array['admin']::public.org_role[])
    and connection_user_id = (select auth.uid())
    and created_by = (select auth.uid())
  );
create policy "admins remove team calendars" on public.team_calendars for delete to authenticated
  using (private.has_org_role(organization_id, array['admin']::public.org_role[]));

-- What the server needs to read the team calendars of a workspace, for any of its members. The
-- token comes back ENCRYPTED (AES-256-GCM); only the server holds the key to use it.
create function public.team_calendar_sources(p_org uuid)
returns table (id uuid, calendar_id text, label text, connection_user_id uuid, connection_status text, token_ciphertext text)
language sql stable security definer set search_path = '' as $$
  select tc.id, tc.calendar_id, tc.label, tc.connection_user_id, cc.status, t.token_ciphertext
  from public.team_calendars tc
  join public.calendar_connections cc on cc.user_id = tc.connection_user_id
  left join private.calendar_tokens t on t.user_id = tc.connection_user_id
  where tc.organization_id = p_org
    and private.has_org_role(p_org)
  order by tc.label;
$$;

revoke all on function public.team_calendar_sources(uuid) from public, anon;
grant execute on function public.team_calendar_sources(uuid) to authenticated;
