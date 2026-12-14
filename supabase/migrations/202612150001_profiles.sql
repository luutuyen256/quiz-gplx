create table gplx_private.profiles_v2 (
  key_hash bytea primary key,
  revision bigint not null default 1 check (revision > 0),
  doc jsonb not null check (octet_length(doc::text) <= 4194304)
);
alter table gplx_private.profiles_v2 enable row level security;
revoke all on gplx_private.profiles_v2 from public, anon, authenticated;
create trigger validate_profiles_v2 before insert or update of doc on gplx_private.profiles_v2
for each row execute function gplx_private.profile_validate_trigger();

create function public.gplx_profiles_v2(access_key text, expected_revision bigint, payload jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  hashed bytea;
  result jsonb;
begin
  if access_key is null or access_key !~ '^gplx-[0-9a-f]{32}$' then raise insufficient_privilege; end if;
  hashed := sha256(convert_to(access_key,'UTF8'));
  if expected_revision = 0 and payload is not null then
    perform pg_advisory_xact_lock(681527408);
    if (select count(*) from gplx_private.profiles_v2) >= 50 then raise exception 'profile_limit'; end if;
    insert into gplx_private.profiles_v2(key_hash,doc) values(hashed,payload);
    return '1'::jsonb;
  end if;
  if expected_revision is null and payload is null then
    select jsonb_build_object('revision',revision,'doc',doc) into result
      from gplx_private.profiles_v2 where key_hash=hashed;
    if not found then raise insufficient_privilege; end if;
    return result;
  end if;
  if expected_revision is null or payload is null then raise invalid_parameter_value; end if;
  update gplx_private.profiles_v2 set revision=revision+1, doc=payload
    where key_hash=hashed and revision=expected_revision returning to_jsonb(revision) into result;
  return coalesce(result,'0'::jsonb);
end;
$$;
revoke all on function public.gplx_profiles_v2(text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.gplx_profiles_v2(text,bigint,jsonb) to anon;
notify pgrst, 'reload schema';
