-- PGlite-compatible replacement for jsonb_object_length.
create or replace function gplx_private.jsonb_object_size(p jsonb)
returns integer language sql immutable set search_path='' as $$
  select count(*)::integer from jsonb_object_keys(p)
$$;

create or replace function gplx_private.validate_personal_doc(p jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare
  e record;
  k text;
  qid integer;
  opt integer;
  n integer;
  ids integer[];
  counts integer[] := array[3,3,3,3,4,3,3,2,3,3,3,3,3,3,2,2,2,3,3,3,3,2,3,3,3,3,4,3,2,3,3,3,3,3,4,4,4,3,3,3,3,2,3,3,4,2,3,3,3,3,3,2,3,3,3,4,3,4,3,4,4,3,4,2,4,4,4,3,3,4,3,3,4,3,4,3,3,3,3,3,3,3,3,3,3,3,3,4,3,3,3,3,3,3,4,3,3,4,3,3,3,4,3,3,3,3,4,3,3,3,3,3,3,3,3,2,4,3,3,4,3,3,4,3,3,3,3,3,3,3,3,4,3,3,3,3,3,4,4,2,3,2,3,3,3,3,3,3,3,4,4,4,3,4,4,4,3,3,3,3,3,3,4,3,4,3,2,2,4,4,4,4,4,4,4,2,4,3,2,3,3,4,3,3,3,3,2,2,2,2,3,3,4,4,2,2,3,4,4,3,2,4,3,4,4,3,2,3,2,2,3,2,3,3,2,3,2,3,3,4,2,2,3,3,3,2,3,4,4,4,4,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,3,2,3,4,2,3,3,3,2,4,4,4,4,4,4,4,3,3,3,4,2,3,3,3,3,3,3,2,3,3,3,3,3,3,3,3,3,3,4,4,4,4,3,4,4,2,4,4,4,4,3,4,4,4,4,4,3,3,3,4,4,3,4,3,2,4,3,3,3,4,4,4,4,3,3,3,3,3,3,4,4,3,3,3,4,3,3,2,2,3,2,3,3,2,4,4,2,2,3,3,2,3,3,2,3,3,3,2,2,2,3,3,3,2,2,3,2,3,2,3,4,3,4,3,4,4,4,4,3,3,4,3,3,4,4,3,4,4,4,3,3,3,3,4,3,3,3,3,3,3,3,3,3,3,3,3,4,3,3,3,4,3,4,2,3,4,3,2,2,2,3,2,2,3,3,3,2,2,3,3,2,2,2,3,3,2,3,4,4,4,4,4,4,4,4,3,4,3,4,3,3,3,4,4,3,3,3,2,3,4,3,3,4,2,2,2,3,3,3,4,3,3,3,3,3,4,2,2,4,4,4,4,2,2,4,3,3,3,3,4,4,4,4,2,2,3,3,2,3,2,2,2,3,2,4,3,4,4,3,3,4,4,2,2,4,3,3,2,2,2,2,4,4,4,2,4,4,2,2,4,3,4,2,3,3,3,3,3,4,4,3,4,3,2,2,4,2,4,2,3,4,2,3,4,3,3,3,2,2,4,4,4,3,3,4,4,3,4,4,3,3,3,4,3,3,3,3,3,2,2,4,3,3,3,3,3,4,2,2,3,2,3,3,2,3,3,3,3,3,2,2,2,3];
  v jsonb;
  mode text;
  value_text text;
begin
  if p is null then return true; end if;
  if jsonb_typeof(p) <> 'object' or octet_length(p::text) > 4194304
     or gplx_private.jsonb_object_size(p) <> 4
     or not (p ? 'attempts' and p ? 'marks' and p ? 'sets' and p ? 'receipts') then
    raise exception using errcode='23514', message='invalid personal document';
  end if;

  if jsonb_typeof(p->'attempts') <> 'object' or gplx_private.jsonb_object_size(p->'attempts') > 5000 then
    raise exception using errcode='23514', message='invalid attempts';
  end if;
  for e in select * from jsonb_each(p->'attempts') loop
    k := e.key;
    if k in ('__proto__','prototype','constructor') or k !~ '^[A-Za-z0-9_-]{1,160}$' then raise exception using errcode='23514', message='unsafe attempt key'; end if;
    v := e.value;
    if jsonb_typeof(v) <> 'object' or gplx_private.jsonb_object_size(v) <> 11
       or not (v ? 'id' and v ? 'mode' and v ? 'order' and v ? 'answers' and v ? 'idx'
               and v ? 'submitted' and v ? 'retry' and v ? 'parentId' and v ? 'device'
               and v ? 'updatedAt' and v ? 'startedAt') then
      raise exception using errcode='23514', message='invalid attempt';
    end if;
    if jsonb_typeof(v->'id') <> 'string' or v->>'id' <> k or v->>'id' !~ '^[A-Za-z0-9_-]{1,160}$' then
      raise exception using errcode='23514', message='invalid attempt id';
    end if;
    mode := v->>'mode';
    if jsonb_typeof(v->'mode') <> 'string' or mode not in ('full','visual','custom') then
      raise exception using errcode='23514', message='invalid attempt mode';
    end if;
    if jsonb_typeof(v->'order') <> 'array' or jsonb_array_length(v->'order') > 600 then
      raise exception using errcode='23514', message='invalid attempt order';
    end if;
    ids := array[]::integer[];
    for value_text in select value::text from jsonb_array_elements(v->'order') loop
      if value_text !~ '^[1-9][0-9]{0,2}$' then raise exception using errcode='23514', message='invalid question id'; end if;
      qid := value_text::integer;
      if qid > 600 or qid = any(ids) then raise exception using errcode='23514', message='invalid question order'; end if;
      if mode='visual' and not (qid=36 or qid=37 or (qid between 227 and 231) or (qid between 286 and 289) or (qid between 295 and 600)) then
        raise exception using errcode='23514', message='visual attempt contains non-visual question';
      end if;
      ids := array_append(ids,qid);
    end loop;
    if jsonb_typeof(v->'answers') <> 'object' or gplx_private.jsonb_object_size(v->'answers') > 600 then
      raise exception using errcode='23514', message='invalid answers';
    end if;
    for e in select * from jsonb_each(v->'answers') loop
      if e.key !~ '^([1-9]|[1-9][0-9]{1,2})$' or e.key::integer > 600 or not (e.key::integer = any(ids)) then
        raise exception using errcode='23514', message='answer is not in order';
      end if;
      if jsonb_typeof(e.value) <> 'number' or e.value #>> '{}' !~ '^[1-9][0-9]*$' then
        raise exception using errcode='23514', message='invalid answer';
      end if;
      opt := (e.value #>> '{}')::integer;
      if opt > counts[e.key::integer] then raise exception using errcode='23514', message='answer option out of range'; end if;
    end loop;
    if jsonb_typeof(v->'idx') <> 'number' or v->'idx' #>> '{}' !~ '^[0-9]+$' then raise exception using errcode='23514', message='invalid index'; end if;
    n := (v->'idx' #>> '{}')::integer;
    if n >= coalesce(array_length(ids,1),0) then raise exception using errcode='23514', message='index out of range'; end if;
    if jsonb_typeof(v->'submitted') <> 'boolean' or jsonb_typeof(v->'retry') <> 'boolean' then raise exception using errcode='23514', message='invalid attempt flags'; end if;
    if jsonb_typeof(v->'parentId') <> 'null' and (jsonb_typeof(v->'parentId') <> 'string' or v->>'parentId' !~ '^[A-Za-z0-9_-]{1,160}$') then raise exception using errcode='23514', message='invalid parent id'; end if;
    -- Count non-BMP characters as two UTF-16 units, just like JS string.length.
    if jsonb_typeof(v->'device') <> 'string' or length(regexp_replace(v->>'device', '[^\u0001-\uFFFF]', 'xx', 'g')) > 200 then raise exception using errcode='23514', message='invalid device'; end if;
    for k in select unnest(array['updatedAt','startedAt']) loop
      if jsonb_typeof(v->k) <> 'null' then
        if jsonb_typeof(v->k) <> 'string' or length(v->>k) > 80 or
           v->>k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}([T ][0-9]{2}:[0-9]{2}(:[0-5][0-9]([.][0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})?)?$'
        then raise exception using errcode='23514', message='invalid date'; end if;
        begin perform (v->>k)::timestamptz; exception when others then raise exception using errcode='23514', message='invalid date'; end;
      end if;
    end loop;
  end loop;

  if jsonb_typeof(p->'marks') <> 'object' or gplx_private.jsonb_object_size(p->'marks') <> 2 or not (p->'marks' ? 'selected' and p->'marks' ? 'learned') then raise exception using errcode='23514', message='invalid marks'; end if;
  for k in select unnest(array['selected','learned']) loop
    if jsonb_typeof(p->'marks'->k) <> 'object' or gplx_private.jsonb_object_size(p->'marks'->k) > 600 then raise exception using errcode='23514', message='invalid marks map'; end if;
    for e in select * from jsonb_each(p->'marks'->k) loop
      if e.key !~ '^([1-9]|[1-9][0-9]{1,2})$' or e.key::integer > 600 or jsonb_typeof(e.value) <> 'boolean' then raise exception using errcode='23514', message='invalid mark'; end if;
    end loop;
  end loop;

  if jsonb_typeof(p->'sets') <> 'object' or gplx_private.jsonb_object_size(p->'sets') > 1000 then raise exception using errcode='23514', message='invalid sets'; end if;
  for e in select * from jsonb_each(p->'sets') loop
    if e.key in ('__proto__','prototype','constructor') or e.key !~ '^[A-Za-z0-9_-]{1,160}$' or jsonb_typeof(e.value) <> 'object' or gplx_private.jsonb_object_size(e.value) <> 3
       or not (e.value ? 'id' and e.value ? 'order' and e.value ? 'label')
       or jsonb_typeof(e.value->'id') <> 'string' or e.value->>'id' <> e.key or e.value->>'id' !~ '^[A-Za-z0-9_-]{1,160}$'
       or jsonb_typeof(e.value->'label') <> 'string' or length(regexp_replace(e.value->>'label', '[^\u0001-\uFFFF]', 'xx', 'g')) > 300
       or jsonb_typeof(e.value->'order') <> 'array' or jsonb_array_length(e.value->'order') > 600 then
      raise exception using errcode='23514', message='invalid set';
    end if;
    ids := array[]::integer[];
    for value_text in select value::text from jsonb_array_elements(e.value->'order') loop
      if value_text !~ '^[1-9][0-9]{0,2}$' or value_text::integer > 600 or value_text::integer = any(ids) then raise exception using errcode='23514', message='invalid set order'; end if;
      ids := array_append(ids,value_text::integer);
    end loop;
  end loop;

  if jsonb_typeof(p->'receipts') <> 'object' or gplx_private.jsonb_object_size(p->'receipts') > 10000 then raise exception using errcode='23514', message='invalid receipts'; end if;
  for e in select * from jsonb_each(p->'receipts') loop
    if e.key in ('__proto__','prototype','constructor') or e.key !~ '^[A-Za-z0-9_-]{1,160}$' or e.value <> 'true'::jsonb then raise exception using errcode='23514', message='invalid receipt'; end if;
  end loop;
  return true;
end;
$$;

create or replace function gplx_private.profile_validate_trigger()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.doc is not null then perform gplx_private.validate_personal_doc(new.doc); end if;
  return new;
end;
$$;

-- Protect future writes without blocking installation or rotation on an old bad row.
drop trigger if exists gplx_profile_validate on gplx_private.profile;
create trigger gplx_profile_validate before insert or update of doc on gplx_private.profile
for each row execute function gplx_private.profile_validate_trigger();
revoke all on function gplx_private.jsonb_object_size(jsonb) from public, anon, authenticated;
revoke all on function gplx_private.validate_personal_doc(jsonb) from public, anon, authenticated;
revoke all on function gplx_private.profile_validate_trigger() from public, anon, authenticated;
