-- In Supabase the auth schema belongs to supabase_admin, so the grant of usage on it in the first
-- migration only raises a warning. PL/pgSQL looks up auth.uid() by name as scope_writer, and every
-- scope_write fails with "permission denied for schema auth".
--
-- A SQL-standard body is bound to auth.uid() here, by the migration role, and later calls only need
-- EXECUTE on it, which Supabase already gives to PUBLIC. scope_writer gets no access to the schema
-- and no role membership. RLS policies and column defaults are bound in the same way.
create function scope_private.actor_uid() returns uuid
language sql stable security invoker set search_path = ''
return auth.uid();
revoke all on function scope_private.actor_uid() from public, anon, authenticated;
grant execute on function scope_private.actor_uid() to scope_writer;

-- Same bodies as in the two previous migrations, except for actor_uid().
-- Replacing them keeps their OID, owner and ACL.
create or replace function scope_private.scope_write(op text, org uuid, project uuid, change_id uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  member_role text;
  p public.projects;
  c public.changes;
  event_kind text;
  result jsonb;
  customer uuid;
  price bigint;
  delivery date;
begin
  if scope_private.actor_uid() is null then raise sqlstate 'PT401'; end if;
  select role into member_role from public.memberships
    where organization_id = org and user_id = scope_private.actor_uid() and active for share;
  if not found then raise sqlstate 'PT404'; end if;

  if op = 'createProject' then
    if member_role <> 'agency' then raise sqlstate 'PT403'; end if;
    customer := (payload->>'clientId')::uuid;
    perform from public.clients where organization_id = org and id = customer;
    if not found then raise sqlstate 'PT404'; end if;
    price := (payload->>'baseBudgetCents')::bigint;
    delivery := (payload->>'baseDueDate')::date;
    insert into public.projects(organization_id,client_id,name,base_budget_cents,budget_cents,base_due_date,due_date)
      values (org,customer,payload->>'name',price,price,delivery,delivery) returning * into p;
    event_kind := 'project_created';
    result := scope_private.project_json(p);
  else
    select * into p from public.projects where organization_id = org and id = project for update;
    if not found then raise sqlstate 'PT404'; end if;
    if op = 'createChange' then
      if member_role <> 'agency' then raise sqlstate 'PT403'; end if;
      insert into public.changes(organization_id,project_id,title,scope,extra_cents,extra_days)
        values (org,p.id,payload->>'title',payload->>'scope',
          (payload->>'extraCents')::bigint,(payload->>'extraDays')::integer) returning * into c;
      event_kind := 'drafted';
    else
      select * into c from public.changes
        where organization_id = org and project_id = p.id and id = change_id for update;
      if not found then raise sqlstate 'PT404'; end if;
      if op = 'submitChange' then
        if member_role <> 'agency' then raise sqlstate 'PT403'; end if;
        if c.status <> 'draft' then raise sqlstate 'PT409'; end if;
        event_kind := 'submitted';
      elsif op = 'decideChange' then
        if member_role <> 'client' then raise sqlstate 'PT403'; end if;
        if c.status <> 'submitted' then raise sqlstate 'PT409'; end if;
        event_kind := payload->>'decision';
        if event_kind is null or event_kind not in ('approved','rejected') then raise sqlstate 'PT422'; end if;
        if event_kind = 'approved' then
          if p.budget_cents + c.extra_cents > 9007199254740991
            or p.due_date + c.extra_days > date '9999-12-31' then raise sqlstate 'PT409'; end if;
          p.budget_cents := p.budget_cents + c.extra_cents;
          p.due_date := p.due_date + c.extra_days;
        end if;
      else raise sqlstate 'PT400';
      end if;
      update public.changes set status = event_kind,
        reason = case when event_kind = 'rejected' then payload->>'reason' end
        where organization_id = org and project_id = p.id and id = c.id returning * into strict c;
    end if;
    result := scope_private.change_json(c);
  end if;

  update public.projects set last_sequence = last_sequence + 1,
    budget_cents = p.budget_cents, due_date = p.due_date
    where organization_id = org and id = p.id returning * into strict p;
  insert into public.audit_events(organization_id,project_id,sequence,change_id,kind,snapshot)
    values (org,p.id,p.last_sequence,c.id,event_kind,
      case when c.id is null then result->'base' else result end);
  return result;
end $$;

create or replace function public.scope_write(op text, org uuid, project uuid, change_id uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  delivery text;
  allowed text[];
begin
  if scope_private.actor_uid() is null then raise sqlstate 'PT401'; end if;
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

-- An early version of this migration made scope_writer a member of authenticated. Undo it if present,
-- and stop if the writer depends on any other role or cannot identify the actor.
do $$
begin
  if exists (select from pg_auth_members
    where roleid = 'authenticated'::regrole and member = 'scope_writer'::regrole) then
    revoke authenticated from scope_writer;
  end if;
  if exists (select from pg_auth_members where member = 'scope_writer'::regrole) then
    raise exception 'scope_writer must not inherit from other roles';
  end if;
  if not has_function_privilege('scope_writer', 'auth.uid()', 'execute') then
    raise exception 'scope_writer needs execute on auth.uid()';
  end if;
end $$;
