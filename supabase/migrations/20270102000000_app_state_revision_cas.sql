-- Versioned commits prevent stale API instances from silently overwriting
-- newer workspace state. A conflict is returned without changing the row.
alter table public.app_state
  add column if not exists revision bigint not null default 1 check (revision > 0);

create or replace function public.commit_app_state(next_payload jsonb, expected_revision bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_revision bigint;
begin
  if expected_revision = 0 then
    insert into public.app_state (id, payload, revision, updated_at)
    values ('atlasiq', next_payload, 1, now())
    on conflict (id) do nothing
    returning revision into next_revision;
  else
    update public.app_state
    set payload = next_payload,
        revision = revision + 1,
        updated_at = now()
    where id = 'atlasiq' and revision = expected_revision
    returning revision into next_revision;
  end if;

  if next_revision is null then
    return jsonb_build_object('conflict', true);
  end if;

  return jsonb_build_object('revision', next_revision);
end;
$$;

revoke all on function public.commit_app_state(jsonb, bigint) from public, anon, authenticated;
grant execute on function public.commit_app_state(jsonb, bigint) to service_role;
