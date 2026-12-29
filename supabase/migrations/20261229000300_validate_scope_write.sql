-- Keep the existing transaction, locks and RLS behind a single validated entry.
-- The old function retains its OID, owner and ACL when moved.
alter function public.scope_write(text,uuid,uuid,uuid,jsonb) set schema scope_private;
revoke all on function scope_private.scope_write(text,uuid,uuid,uuid,jsonb)
  from public, anon, authenticated;

-- Match the HTTP layer's Unicode code point limits and ECMAScript whitespace.
create function scope_private.valid_text(value jsonb, max_length integer)
returns boolean language sql immutable set search_path = '' as $$
  select jsonb_typeof(value) = 'string'
    and char_length(value #>> '{}') between 1 and max_length
    and btrim(value #>> '{}', U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') <> ''
$$;

-- Check the JSON type before any cast. Accept integral numbers such as 1.0,
-- but never round fractions or coerce strings, booleans or JSON null.
create function scope_private.checked_integer(value jsonb, upper_bound bigint)
returns bigint language plpgsql immutable set search_path = '' as $$
declare
  n numeric;
begin
  if jsonb_typeof(value) is distinct from 'number' then raise sqlstate 'PT422'; end if;
  n := value::numeric;
  if n <> trunc(n) or n not between 0 and upper_bound then raise sqlstate 'PT422'; end if;
  return n::bigint;
end $$;

revoke all on function scope_private.valid_text, scope_private.checked_integer from public, anon, authenticated;
grant execute on function scope_private.valid_text, scope_private.checked_integer to scope_writer;

create function public.scope_write(op text, org uuid, project uuid, change_id uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  delivery text;
  allowed text[];
begin
  if auth.uid() is null then raise sqlstate 'PT401'; end if;
  if op = 'submitChange' then
    -- The HTTP operation has no body. PostgREST maps a null argument to SQL NULL.
    if payload is not null then raise sqlstate 'PT422'; end if;
  else
    if jsonb_typeof(payload) is distinct from 'object' then raise sqlstate 'PT422'; end if;
    case op
      when 'createProject' then
        allowed := array['name','clientId','baseBudgetCents','baseDueDate'];
        if scope_private.valid_text(payload->'name',160) is not true
          or jsonb_typeof(payload->'clientId') is distinct from 'string'
          or jsonb_typeof(payload->'baseDueDate') is distinct from 'string'
        then raise sqlstate 'PT422'; end if;
        if payload->>'clientId' !~ '^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$'
        then raise sqlstate 'PT400'; end if;
        delivery := payload->>'baseDueDate';
        if delivery !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or left(delivery,4) = '0000'
          or not pg_input_is_valid(delivery,'date')
        then raise sqlstate 'PT422'; end if;
        payload := jsonb_set(payload,'{baseBudgetCents}',to_jsonb(
          scope_private.checked_integer(payload->'baseBudgetCents',9007199254740991)));
      when 'createChange' then
        allowed := array['title','scope','extraCents','extraDays'];
        if scope_private.valid_text(payload->'title',160) is not true
          or scope_private.valid_text(payload->'scope',5000) is not true
        then raise sqlstate 'PT422'; end if;
        payload := jsonb_set(payload,'{extraCents}',to_jsonb(
          scope_private.checked_integer(payload->'extraCents',9007199254740991)));
        payload := jsonb_set(payload,'{extraDays}',to_jsonb(
          scope_private.checked_integer(payload->'extraDays',3650)));
      when 'decideChange' then
        case payload->'decision'
          when '"approved"'::jsonb then allowed := array['decision'];
          when '"rejected"'::jsonb then
            allowed := array['decision','reason'];
            if scope_private.valid_text(payload->'reason',1000) is not true
            then raise sqlstate 'PT422'; end if;
          else raise sqlstate 'PT422';
        end case;
      else raise sqlstate 'PT400';
    end case;
    if not (payload ?& allowed) or payload - allowed <> '{}'::jsonb then raise sqlstate 'PT422'; end if;
  end if;
  return scope_private.scope_write(op, org, project, change_id, payload);
end $$;

revoke all on function public.scope_write from public, anon;
grant execute on function public.scope_write to authenticated;
grant create on schema public to scope_writer;
alter function public.scope_write owner to scope_writer;
revoke create on schema public from scope_writer;
