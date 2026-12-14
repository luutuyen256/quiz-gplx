-- One compact snapshot per account. Apply once, in a transaction. No changes to Auth.
create table public.gplx_progress_v1 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  doc jsonb not null check (
    octet_length(doc::text) <= 4194304 and
    (jsonb_typeof(doc) = 'object' and jsonb_typeof(doc->'attempts') = 'object' and
     jsonb_typeof(doc->'sets') = 'object' and jsonb_typeof(doc->'receipts') = 'object' and
     jsonb_typeof(doc #> '{marks,selected}') = 'object' and
     jsonb_typeof(doc #> '{marks,learned}') = 'object') is true
  ),
  updated_at timestamptz not null default now()
);
alter table public.gplx_progress_v1 enable row level security;
revoke all on public.gplx_progress_v1 from public, anon, authenticated;
grant select on public.gplx_progress_v1 to authenticated;
create policy gplx_read_own on public.gplx_progress_v1 for select to authenticated
  using ((select auth.uid()) = user_id);

-- Only this RPC may write. Never take an owner ID from a client. A stale write returns 0.
create function public.gplx_save_v1(expected_revision bigint, payload jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  new_revision bigint;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if expected_revision = 0 then
    insert into public.gplx_progress_v1(user_id,revision,doc)
      values (owner_id,1,payload) on conflict (user_id) do nothing
      returning revision into new_revision;
  else
    update public.gplx_progress_v1 set doc=payload,revision=revision+1,updated_at=now()
      where user_id=owner_id and revision=expected_revision
      returning revision into new_revision;
  end if;
  return coalesce(new_revision,0);
end;
$$;
revoke all on function public.gplx_save_v1(bigint,jsonb) from public, anon, authenticated;
grant execute on function public.gplx_save_v1(bigint,jsonb) to authenticated;
