-- Chạy một lần trong SQL Editor. Giữ kín private_link trong Results.
-- Chạy lại sẽ đổi liên kết trên TẤT CẢ máy, nhưng giữ nguyên tiến độ.
create schema if not exists gplx_private;
revoke all on schema gplx_private from public, anon, authenticated;
create table if not exists gplx_private.profile (
  singleton boolean primary key default true check (singleton),
  key_hash bytea not null,
  revision bigint not null default 0 check (revision >= 0),
  doc jsonb,
  check ((revision=0 and doc is null) or (revision>0 and doc is not null and
    octet_length(doc::text)<=4194304 and (
      jsonb_typeof(doc)='object' and jsonb_typeof(doc->'attempts')='object' and
      jsonb_typeof(doc->'sets')='object' and jsonb_typeof(doc->'receipts')='object' and
      jsonb_typeof(doc #> '{marks,selected}')='object' and
      jsonb_typeof(doc #> '{marks,learned}')='object') is true))
);
alter table gplx_private.profile enable row level security;
revoke all on table gplx_private.profile from public, anon, authenticated;

create or replace function public.gplx_personal_v1(access_key text, expected_revision bigint, payload jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  h bytea;
  result jsonb;
  next_revision bigint;
begin
  if access_key is null or access_key !~ '^[0-9a-f]{64}$' then
    raise insufficient_privilege using message='permission denied';
  end if;
  h := sha256(convert_to(access_key,'UTF8'));
  select jsonb_build_object('revision',revision,'doc',doc) into result
    from gplx_private.profile where singleton and key_hash=h;
  if not found then raise insufficient_privilege using message='permission denied'; end if;
  if expected_revision is null and payload is null then return result; end if;
  if expected_revision is null or payload is null then raise invalid_parameter_value; end if;
  update gplx_private.profile set revision=revision+1, doc=payload
    where singleton and key_hash=h and revision=expected_revision
    returning revision into next_revision;
  return to_jsonb(coalesce(next_revision,0));
end;
$$;
revoke all on function public.gplx_personal_v1(text,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.gplx_personal_v1(text,bigint,jsonb) to anon;
notify pgrst, 'reload schema';

-- Chỉ lưu mã băm. Kết quả trả về liên kết riêng cho chủ dự án.
with secret as materialized (
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as k
), installed as (
  insert into gplx_private.profile(singleton,key_hash)
    select true, sha256(convert_to(k,'UTF8')) from secret
  on conflict(singleton) do update set key_hash=excluded.key_hash
  returning singleton
)
select 'https://luutuyen256.github.io/quiz-gplx/progress.html#personal=' || k as private_link
from secret cross join installed;
