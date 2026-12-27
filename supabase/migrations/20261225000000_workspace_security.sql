create extension if not exists pgcrypto;

create type public.workspace_role as enum ('admin', 'analyst', 'stakeholder');

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 100),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.workspace_role not null default 'stakeholder',
  joined_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table public.datasets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  format text not null check (format in ('csv', 'json', 'jsonl')),
  columns jsonb not null default '[]'::jsonb,
  row_count integer not null default 0 check (row_count >= 0),
  quality_score numeric(5, 2) not null default 0 check (quality_score between 0 and 100),
  content jsonb not null default '[]'::jsonb,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (id, workspace_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  dataset_id uuid,
  title text not null check (char_length(title) between 1 and 160),
  body_markdown text not null,
  evidence_id text not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (dataset_id, workspace_id) references public.datasets(id, workspace_id) on delete set null (dataset_id)
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  status text not null check (status in ('succeeded', 'denied', 'failed')),
  created_at timestamptz not null default now()
);

create index workspace_members_user_idx on public.workspace_members(user_id, workspace_id);
create index datasets_workspace_idx on public.datasets(workspace_id, created_at desc);
create index reports_workspace_idx on public.reports(workspace_id, created_at desc);
create index audit_events_workspace_idx on public.audit_events(workspace_id, created_at desc);

create function public.workspace_role_for(target_workspace uuid)
returns public.workspace_role
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.workspace_members
  where workspace_id = target_workspace and user_id = (select auth.uid())
  limit 1
$$;

create function public.create_workspace(workspace_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_workspace_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if char_length(trim(workspace_name)) < 2 or char_length(trim(workspace_name)) > 100 then
    raise exception 'Workspace name must be between 2 and 100 characters';
  end if;

  insert into public.workspaces (name, created_by)
  values (trim(workspace_name), auth.uid())
  returning id into new_workspace_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (new_workspace_id, auth.uid(), 'admin');

  return new_workspace_id;
end;
$$;

revoke all on function public.workspace_role_for(uuid) from public;
grant execute on function public.workspace_role_for(uuid) to authenticated;
revoke all on function public.create_workspace(text) from public;
grant execute on function public.create_workspace(text) to authenticated;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.datasets enable row level security;
alter table public.reports enable row level security;
alter table public.audit_events enable row level security;

revoke all on public.workspaces from anon, authenticated;
revoke all on public.workspace_members from anon, authenticated;
revoke all on public.datasets from anon, authenticated;
revoke all on public.reports from anon, authenticated;
revoke all on public.audit_events from anon, authenticated;

grant select on public.workspaces to authenticated;
grant select, insert, update on public.workspace_members to authenticated;
grant select, insert, delete on public.datasets to authenticated;
grant select, insert on public.reports to authenticated;
grant select, insert on public.audit_events to authenticated;

create policy "Members can view their workspaces"
  on public.workspaces for select to authenticated
  using (exists (
    select 1 from public.workspace_members member
    where member.workspace_id = id and member.user_id = (select auth.uid())
  ));

create policy "Members can view workspace membership"
  on public.workspace_members for select to authenticated
  using (public.workspace_role_for(workspace_id) is not null);

create policy "Admins can add workspace members"
  on public.workspace_members for insert to authenticated
  with check (public.workspace_role_for(workspace_id) = 'admin');

create policy "Admins can change workspace roles"
  on public.workspace_members for update to authenticated
  using (public.workspace_role_for(workspace_id) = 'admin')
  with check (public.workspace_role_for(workspace_id) = 'admin');

create function public.keep_admin_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.user_id = (select auth.uid()) and old.role = 'admin' and new.role <> 'admin' then
    raise exception 'Admins cannot remove their own Admin role';
  end if;
  return new;
end;
$$;

create trigger workspace_members_keep_admin
  before update of role on public.workspace_members
  for each row execute function public.keep_admin_access();

create policy "Analysts and admins can read dataset content"
  on public.datasets for select to authenticated
  using (public.workspace_role_for(workspace_id) in ('admin', 'analyst'));

create policy "Analysts and admins can add datasets"
  on public.datasets for insert to authenticated
  with check (
    public.workspace_role_for(workspace_id) in ('admin', 'analyst')
    and created_by = (select auth.uid())
  );

create policy "Admins can delete workspace datasets"
  on public.datasets for delete to authenticated
  using (public.workspace_role_for(workspace_id) = 'admin');

create policy "Workspace members can read reports"
  on public.reports for select to authenticated
  using (public.workspace_role_for(workspace_id) is not null);

create policy "Analysts and admins can publish reports"
  on public.reports for insert to authenticated
  with check (
    public.workspace_role_for(workspace_id) in ('admin', 'analyst')
    and created_by = (select auth.uid())
  );

create policy "Admins can read workspace audit events"
  on public.audit_events for select to authenticated
  using (public.workspace_role_for(workspace_id) = 'admin');

create policy "Workspace activity can be recorded by its members"
  on public.audit_events for insert to authenticated
  with check (
    public.workspace_role_for(workspace_id) is not null
    and actor_id = (select auth.uid())
  );
