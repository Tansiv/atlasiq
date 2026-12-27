-- Server-side persistence for the current Node API. The service role key is
-- used only by the backend; browser roles receive no table privileges.
create table public.app_state (
  id text primary key check (id = 'atlasiq'),
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_state enable row level security;
revoke all on public.app_state from anon, authenticated;
grant select, insert, update on public.app_state to service_role;
