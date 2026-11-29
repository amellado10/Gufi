-- Calendar: meetings added in Güfi OS, and a person's own read-only Google Calendar connection.
--
-- Who sees a meeting: every member of the workspace, unless it's private; a private meeting is
-- visible to its creator, the people invited and admins. Creator or admins change and delete it.
--
-- Google Calendar: one connection per person (it's their own Google account). The refresh token is
-- encrypted by the app (AES-256-GCM, key only on the server) before it reaches the database, and
-- it's stored in the non-exposed `private` schema. People reach their own row only, through the
-- security-definer functions at the end of this file. Nobody can read anyone else's connection.

-- ── Meetings ────────────────────────────────────────────────────────────────

create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,       -- all-day: starts_at/ends_at are midnights in the org timezone
  location text check (location is null or length(location) <= 300),
  meeting_url text check (meeting_url is null or (length(meeting_url) <= 2000 and meeting_url ~* '^https?://')),
  notes text check (notes is null or length(notes) <= 10000),
  client_id uuid,
  project_id uuid,
  is_private boolean not null default false,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  check (ends_at >= starts_at),
  check (ends_at - starts_at <= interval '366 days'),
  foreign key (organization_id, client_id) references public.clients (organization_id, id) on delete set null (client_id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete set null (project_id)
);
create index events_org_starts_idx on public.events (organization_id, starts_at);
create index events_project_idx on public.events (project_id) where project_id is not null;

create table public.event_attendees (
  organization_id uuid not null,
  event_id uuid not null,
  user_id uuid not null,
  added_at timestamptz not null default now(),
  primary key (event_id, user_id),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  -- attendees are members of the same workspace
  foreign key (organization_id, user_id) references public.memberships (organization_id, user_id) on delete cascade
);
create index event_attendees_user_idx on public.event_attendees (user_id);

create trigger events_updated_at before update on public.events for each row execute function private.set_updated_at();
create trigger events_keep_org before update on public.events for each row execute function private.keep_organization();
create trigger events_audit after insert or update or delete on public.events for each row execute function private.audit();

-- Visibility from the row's own columns (works for a row being inserted, too).
create function private.event_row_visible(org uuid, creator uuid, priv boolean, e_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org) and (
    not priv
    or creator = (select auth.uid())
    or private.has_org_role(org, array['admin']::public.org_role[])
    or exists (select 1 from public.event_attendees a where a.event_id = e_id and a.user_id = (select auth.uid()))
  );
$$;

create function private.can_see_event(e_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.event_row_visible(e.organization_id, e.created_by, e.is_private, e.id)
    from public.events e where e.id = e_id
  ), false);
$$;

create function private.can_edit_event(e_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.has_org_role(e.organization_id)
       and (e.created_by = (select auth.uid()) or private.has_org_role(e.organization_id, array['admin']::public.org_role[]))
    from public.events e where e.id = e_id
  ), false);
$$;

revoke all on function private.event_row_visible(uuid, uuid, boolean, uuid), private.can_see_event(uuid), private.can_edit_event(uuid) from public;
grant execute on function private.event_row_visible(uuid, uuid, boolean, uuid), private.can_see_event(uuid), private.can_edit_event(uuid) to authenticated;

revoke all on table public.events, public.event_attendees from anon, authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select, insert, delete on public.event_attendees to authenticated;

alter table public.events enable row level security;
alter table public.event_attendees enable row level security;

create policy "see team and own private meetings" on public.events for select to authenticated
  using (private.event_row_visible(organization_id, created_by, is_private, id));
create policy "members add meetings" on public.events for insert to authenticated
  with check (private.has_org_role(organization_id) and created_by = (select auth.uid()));
create policy "creator or admins change meetings" on public.events for update to authenticated
  using (private.has_org_role(organization_id) and (created_by = (select auth.uid()) or private.has_org_role(organization_id, array['admin']::public.org_role[])))
  with check (private.has_org_role(organization_id) and (created_by = (select auth.uid()) or private.has_org_role(organization_id, array['admin']::public.org_role[])));
create policy "creator or admins delete meetings" on public.events for delete to authenticated
  using (private.has_org_role(organization_id) and (created_by = (select auth.uid()) or private.has_org_role(organization_id, array['admin']::public.org_role[])));

create policy "see attendees of visible meetings" on public.event_attendees for select to authenticated
  using (private.can_see_event(event_id));
create policy "creator or admins invite" on public.event_attendees for insert to authenticated
  with check (private.can_edit_event(event_id));
create policy "creator or admins uninvite" on public.event_attendees for delete to authenticated
  using (private.can_edit_event(event_id));

-- ── Google Calendar connection (read-only, per person) ──────────────────────

create table public.calendar_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  provider text not null default 'google' check (provider = 'google'),
  google_email text check (google_email is null or length(google_email) <= 320),
  status text not null default 'connected' check (status in ('connected', 'needs_reconnect')),
  connected_at timestamptz not null default now(),
  last_synced_at timestamptz,
  last_error text check (last_error is null or length(last_error) <= 500)
);

-- Encrypted refresh tokens. Not exposed through the API; only the functions below touch it.
create table private.calendar_tokens (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token_ciphertext text not null check (length(token_ciphertext) between 1 and 8000),
  updated_at timestamptz not null default now()
);
revoke all on table private.calendar_tokens from public, anon, authenticated;

revoke all on table public.calendar_connections from anon, authenticated;
grant select on public.calendar_connections to authenticated;
alter table public.calendar_connections enable row level security;
create policy "see own calendar connection" on public.calendar_connections for select to authenticated
  using (user_id = (select auth.uid()));

create function public.save_calendar_connection(p_google_email text, p_token_ciphertext text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  insert into private.calendar_tokens (user_id, token_ciphertext) values (me, p_token_ciphertext)
  on conflict (user_id) do update set token_ciphertext = excluded.token_ciphertext, updated_at = now();
  insert into public.calendar_connections (user_id, google_email, status, connected_at, last_error)
  values (me, left(p_google_email, 320), 'connected', now(), null)
  on conflict (user_id) do update
    set google_email = excluded.google_email, status = 'connected', connected_at = now(), last_error = null;
end;
$$;

-- The caller's own encrypted token (useless without the server's key).
create function public.calendar_token() returns text
language sql stable security definer set search_path = '' as $$
  select token_ciphertext from private.calendar_tokens where user_id = (select auth.uid());
$$;

create function public.set_calendar_status(p_status text, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('connected', 'needs_reconnect') then
    raise exception 'Unknown status.' using errcode = '22023';
  end if;
  update public.calendar_connections
  set status = p_status,
      last_error = left(p_error, 500),
      last_synced_at = case when p_status = 'connected' and p_error is null then now() else last_synced_at end
  where user_id = (select auth.uid());
end;
$$;

create function public.disconnect_calendar() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.calendar_tokens where user_id = (select auth.uid());
  delete from public.calendar_connections where user_id = (select auth.uid());
end;
$$;

revoke all on function public.save_calendar_connection(text, text), public.calendar_token(), public.set_calendar_status(text, text), public.disconnect_calendar() from public, anon;
grant execute on function public.save_calendar_connection(text, text), public.calendar_token(), public.set_calendar_status(text, text), public.disconnect_calendar() to authenticated;
