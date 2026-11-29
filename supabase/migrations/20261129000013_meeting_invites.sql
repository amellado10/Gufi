-- Meeting invites through Google Calendar (owner decision, 2026-11-29). The person who sends an
-- invite creates the event in their OWN Google Calendar with the guests; Google emails them.
-- Every send / update / cancel is an explicit action in the app; nothing is sent automatically.

-- ── Connections that may write (edit events) ────────────────────────────────

alter table public.calendar_connections add column can_write boolean not null default false;

drop function public.save_calendar_connection(text, text);
create function public.save_calendar_connection(p_google_email text, p_token_ciphertext text, p_can_write boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  insert into private.calendar_tokens (user_id, token_ciphertext) values (me, p_token_ciphertext)
  on conflict (user_id) do update set token_ciphertext = excluded.token_ciphertext, updated_at = now();
  insert into public.calendar_connections (user_id, google_email, status, connected_at, last_error, can_write)
  values (me, left(p_google_email, 320), 'connected', now(), null, coalesce(p_can_write, false))
  on conflict (user_id) do update
    set google_email = excluded.google_email, status = 'connected', connected_at = now(), last_error = null, can_write = excluded.can_write;
end;
$$;
revoke all on function public.save_calendar_connection(text, text, boolean) from public, anon;
grant execute on function public.save_calendar_connection(text, text, boolean) to authenticated;

-- ── The Google event behind a meeting ───────────────────────────────────────

alter table public.events
  add column google_event_id text check (google_event_id is null or (length(google_event_id) between 5 and 1024 and google_event_id ~ '^[a-v0-9]+$')),
  add column google_owner_id uuid references public.profiles (id) on delete set null, -- whose calendar holds it
  add column invite_sent_at timestamptz,
  add constraint events_invite_complete check ((google_event_id is null) = (invite_sent_at is null));
create unique index events_google_event_uq on public.events (google_owner_id, google_event_id) where google_event_id is not null;

-- ── Guests (clients and anyone else invited by email) ───────────────────────

alter table public.contacts add constraint contacts_org_id_uq unique (organization_id, id);

create table public.event_guests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  event_id uuid not null,
  email text not null check (length(email) <= 320 and email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name text check (name is null or length(name) <= 160),
  contact_id uuid,
  added_at timestamptz not null default now(),
  unique (event_id, email),
  foreign key (organization_id, event_id) references public.events (organization_id, id) on delete cascade,
  foreign key (organization_id, contact_id) references public.contacts (organization_id, id) on delete set null (contact_id)
);
create index event_guests_event_idx on public.event_guests (event_id);

create trigger event_guests_audit after insert or update or delete on public.event_guests for each row execute function private.audit();

revoke all on table public.event_guests from anon, authenticated;
grant select, insert, delete on public.event_guests to authenticated;
alter table public.event_guests enable row level security;

create policy "see guests of visible meetings" on public.event_guests for select to authenticated
  using (private.can_see_event(event_id));
create policy "creator or admins add guests" on public.event_guests for insert to authenticated
  with check (private.can_edit_event(event_id));
create policy "creator or admins remove guests" on public.event_guests for delete to authenticated
  using (private.can_edit_event(event_id));
