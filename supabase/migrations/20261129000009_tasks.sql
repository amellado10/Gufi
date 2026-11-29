-- Tasks: project boards (backlog → done) and internal tasks, with assignees, subtasks, comments and
-- an automatic history of important changes. Card order within a column is persistent (`position`).
--
-- Who sees a task:
--   admins and project managers: every task in the organization
--   anyone: tasks they created or are assigned to
--   project members (e.g. design & development): every task of their projects
-- Who changes a task: admins, project managers, members of its project, its assignees and creator.

create type public.task_status as enum ('backlog', 'todo', 'in_progress', 'review', 'done');
create type public.task_priority as enum ('low', 'medium', 'high', 'urgent');

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid,                               -- null = internal task (not tied to a project)
  parent_task_id uuid,                           -- set = subtask
  title text not null check (length(btrim(title)) between 1 and 300),
  description text check (description is null or length(description) <= 20000),
  status public.task_status not null default 'todo',
  priority public.task_priority not null default 'medium',
  due_date date,
  estimate_minutes integer check (estimate_minutes is null or estimate_minutes between 1 and 100000),
  position double precision not null default 0,  -- order within a status column
  blocked boolean not null default false,
  blocked_reason text check (blocked_reason is null or length(blocked_reason) <= 1000),
  completed_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, project_id) references public.projects (organization_id, id) on delete cascade,
  foreign key (organization_id, parent_task_id) references public.tasks (organization_id, id) on delete cascade,
  check (parent_task_id is null or parent_task_id <> id)
);
create index tasks_project_status_idx on public.tasks (project_id, status, position);
create index tasks_org_due_idx on public.tasks (organization_id, due_date) where due_date is not null;
create index tasks_parent_idx on public.tasks (parent_task_id);

create table public.task_assignees (
  organization_id uuid not null,
  task_id uuid not null,
  user_id uuid not null,
  assigned_by uuid default auth.uid() references public.profiles (id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (task_id, user_id),
  foreign key (organization_id, task_id) references public.tasks (organization_id, id) on delete cascade,
  foreign key (organization_id, user_id) references public.memberships (organization_id, user_id) on delete cascade
);
create index task_assignees_user_idx on public.task_assignees (user_id);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 10000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  foreign key (organization_id, task_id) references public.tasks (organization_id, id) on delete cascade
);
create index task_comments_task_idx on public.task_comments (task_id, created_at);

-- History shown on the task (moves, assignments, due dates…), written by triggers only.
create table public.task_events (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  task_id uuid not null,
  actor_id uuid,
  kind text not null check (kind in ('created', 'status', 'assigned', 'unassigned', 'due_date', 'priority', 'blocked', 'unblocked', 'title')),
  detail jsonb,
  created_at timestamptz not null default now(),
  foreign key (organization_id, task_id) references public.tasks (organization_id, id) on delete cascade
);
create index task_events_task_idx on public.task_events (task_id, created_at);

-- ── Integrity ───────────────────────────────────────────────────────────────

-- A subtask belongs to the same project as its parent, and subtasks don't nest.
create function private.check_task_parent() returns trigger
language plpgsql set search_path = '' as $$
declare
  parent public.tasks;
begin
  if new.parent_task_id is null then
    return new;
  end if;
  select * into parent from public.tasks where id = new.parent_task_id;
  if parent.parent_task_id is not null then
    raise exception 'Subtasks can''t have their own subtasks.' using errcode = '23514';
  end if;
  if parent.project_id is distinct from new.project_id then
    raise exception 'A subtask belongs to the same project as its task.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger tasks_parent before insert or update of parent_task_id, project_id on public.tasks
  for each row execute function private.check_task_parent();

-- completed_at follows the Done column; blocked_reason only while blocked.
create function private.track_task_state() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    new.completed_at := now();
  elsif new.status <> 'done' then
    new.completed_at := null;
  end if;
  if not new.blocked then
    new.blocked_reason := null;
  end if;
  return new;
end;
$$;
create trigger tasks_state before insert or update on public.tasks for each row execute function private.track_task_state();

create trigger tasks_updated_at before update on public.tasks for each row execute function private.set_updated_at();
create trigger tasks_keep_org before update on public.tasks for each row execute function private.keep_organization();

-- ── History ─────────────────────────────────────────────────────────────────

create function private.log_task_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_events (organization_id, task_id, actor_id, kind) values (new.organization_id, new.id, auth.uid(), 'created');
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into public.task_events (organization_id, task_id, actor_id, kind, detail)
    values (new.organization_id, new.id, auth.uid(), 'status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.due_date is distinct from old.due_date then
    insert into public.task_events (organization_id, task_id, actor_id, kind, detail)
    values (new.organization_id, new.id, auth.uid(), 'due_date', jsonb_build_object('from', old.due_date, 'to', new.due_date));
  end if;
  if new.priority is distinct from old.priority then
    insert into public.task_events (organization_id, task_id, actor_id, kind, detail)
    values (new.organization_id, new.id, auth.uid(), 'priority', jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.blocked is distinct from old.blocked then
    insert into public.task_events (organization_id, task_id, actor_id, kind, detail)
    values (new.organization_id, new.id, auth.uid(), case when new.blocked then 'blocked' else 'unblocked' end,
            case when new.blocked then jsonb_build_object('reason', new.blocked_reason) end);
  end if;
  if new.title is distinct from old.title then
    insert into public.task_events (organization_id, task_id, actor_id, kind, detail)
    values (new.organization_id, new.id, auth.uid(), 'title', jsonb_build_object('from', old.title, 'to', new.title));
  end if;
  return new;
end;
$$;
create trigger tasks_history after insert or update on public.tasks for each row execute function private.log_task_change();

create function private.log_task_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record := coalesce(new, old);
begin
  -- Skip when the whole task (or organization) is being deleted.
  if not exists (select 1 from public.tasks where id = r.task_id) then
    return r;
  end if;
  insert into public.task_events (organization_id, task_id, actor_id, kind, detail)
  values (r.organization_id, r.task_id, auth.uid(), case when tg_op = 'INSERT' then 'assigned' else 'unassigned' end,
          jsonb_build_object('user_id', r.user_id));
  return r;
end;
$$;
create trigger task_assignees_history after insert or delete on public.task_assignees for each row execute function private.log_task_assignment();

-- ── Permission helpers ──────────────────────────────────────────────────────

-- Visibility from a task's own columns (so it also works for a row being inserted, which a lookup
-- by id couldn't see yet).
create function private.task_row_visible(org uuid, project uuid, parent uuid, creator uuid, t_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, array['admin', 'project_manager']::public.org_role[])
      or creator = (select auth.uid())
      or exists (select 1 from public.task_assignees a where a.task_id = t_id and a.user_id = (select auth.uid()))
      or (project is not null and private.is_project_member(project))
      -- subtasks are visible to whoever can see their parent through its creator or assignees
      or (parent is not null and exists (
            select 1 from public.tasks pt
            where pt.id = parent and (
              pt.created_by = (select auth.uid())
              or exists (select 1 from public.task_assignees a where a.task_id = pt.id and a.user_id = (select auth.uid()))
            )));
$$;

create function private.can_see_task(t_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select private.task_row_visible(t.organization_id, t.project_id, t.parent_task_id, t.created_by, t.id)
    from public.tasks t where t.id = t_id
  ), false);
$$;

-- Creating a task: admins/PMs anywhere; project members in their projects; anyone for internal tasks.
create function private.can_add_task(org uuid, project uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_org_role(org, array['admin', 'project_manager']::public.org_role[])
      or (project is not null and private.is_project_member(project))
      or (project is null and private.has_org_role(org));
$$;

revoke all on function private.task_row_visible(uuid, uuid, uuid, uuid, uuid), private.can_see_task(uuid), private.can_add_task(uuid, uuid) from public;
grant execute on function private.task_row_visible(uuid, uuid, uuid, uuid, uuid), private.can_see_task(uuid), private.can_add_task(uuid, uuid) to authenticated;

-- ── Grants and RLS ──────────────────────────────────────────────────────────

revoke all on table public.tasks, public.task_assignees, public.task_comments, public.task_events from anon, authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, delete on public.task_assignees to authenticated;
grant select, insert, delete on public.task_comments to authenticated;
grant update (body, edited_at) on public.task_comments to authenticated;
grant select on public.task_events to authenticated;

alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_events enable row level security;

create policy "see permitted tasks" on public.tasks for select to authenticated
  using (private.task_row_visible(organization_id, project_id, parent_task_id, created_by, id));
create policy "add tasks" on public.tasks for insert to authenticated
  with check (private.can_add_task(organization_id, project_id) and created_by = (select auth.uid()));
create policy "change permitted tasks" on public.tasks for update to authenticated
  using (private.task_row_visible(organization_id, project_id, parent_task_id, created_by, id))
  with check (private.task_row_visible(organization_id, project_id, parent_task_id, created_by, id));
create policy "delete tasks (admins, PMs, creator)" on public.tasks for delete to authenticated
  using (
    private.has_org_role(organization_id, array['admin', 'project_manager']::public.org_role[])
    or created_by = (select auth.uid())
  );

create policy "see assignees of visible tasks" on public.task_assignees for select to authenticated
  using (private.can_see_task(task_id));
create policy "assign on visible tasks" on public.task_assignees for insert to authenticated
  with check (private.can_see_task(task_id));
create policy "unassign on visible tasks" on public.task_assignees for delete to authenticated
  using (private.can_see_task(task_id));

create policy "see comments of visible tasks" on public.task_comments for select to authenticated
  using (private.can_see_task(task_id));
create policy "comment on visible tasks" on public.task_comments for insert to authenticated
  with check (private.can_see_task(task_id) and author_id = (select auth.uid()));
create policy "edit own comments" on public.task_comments for update to authenticated
  using (author_id = (select auth.uid())) with check (author_id = (select auth.uid()));
create policy "delete own comments (admins any)" on public.task_comments for delete to authenticated
  using (author_id = (select auth.uid()) or private.has_org_role(organization_id, array['admin']::public.org_role[]));

create policy "see history of visible tasks" on public.task_events for select to authenticated
  using (private.can_see_task(task_id));
