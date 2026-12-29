create schema scope_private;
grant usage on schema scope_private to authenticated, scope_writer;

create function scope_private.project_json(p public.projects) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id',p.id,'organizationId',p.organization_id,
    'base',jsonb_build_object('name',p.name,'clientId',p.client_id,
      'baseBudgetCents',p.base_budget_cents,'baseDueDate',p.base_due_date),
    'budgetCents',p.budget_cents,'dueDate',p.due_date)
$$;
create function scope_private.change_json(c public.changes) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',c.id,'projectId',c.project_id,
    'proposal',jsonb_build_object('title',c.title,'scope',c.scope,
      'extraCents',c.extra_cents,'extraDays',c.extra_days),
    'status',c.status,'reason',c.reason))
$$;
revoke all on all functions in schema scope_private from public, anon;
grant execute on all functions in schema scope_private to authenticated, scope_writer;

-- A single snapshot for membership, parent visibility and the complete list.
create function public.scope_read(op text, org uuid, project uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  member_role text;
  parent public.projects;
  result jsonb;
begin
  if auth.uid() is null then raise sqlstate 'PT401'; end if;
  if op = 'getMe' then
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'organization',jsonb_build_object('id',o.id,'name',o.name),
      'role',m.role,'clientId',m.client_id)) order by m.created_at,o.id)
      into result from public.memberships m join public.organizations o on o.id = m.organization_id
      where m.user_id = auth.uid() and m.active;
    return jsonb_build_object('userId',auth.uid(),'memberships',coalesce(result,'[]'));
  end if;
  select role into member_role from public.memberships
    where organization_id = org and user_id = auth.uid() and active;
  if not found then raise sqlstate 'PT404'; end if;
  if op = 'listClients' then
    if member_role <> 'agency' then raise sqlstate 'PT403'; end if;
    select jsonb_agg(jsonb_build_object('id',id,'name',name) order by created_at,id)
      into result from public.clients where organization_id = org;
  elsif op = 'listProjects' then
    select jsonb_agg(scope_private.project_json(p) order by created_at,id)
      into result from public.projects p where organization_id = org;
  else
    select * into parent from public.projects where organization_id = org and id = project;
    if not found then raise sqlstate 'PT404'; end if;
    case op
      when 'getProject' then return scope_private.project_json(parent);
      when 'listChanges' then
        select jsonb_agg(scope_private.change_json(c) order by created_at,id)
          into result from public.changes c where organization_id = org and project_id = project;
      when 'listEvents' then
        select jsonb_agg(jsonb_build_object('sequence',sequence,'actorId',actor_id,
          'occurredAt',occurred_at,'kind',kind,'projectId',project_id,
          case when change_id is null then 'base' else 'change' end,snapshot) order by sequence)
          into result from public.audit_events where organization_id = org and project_id = project;
      else raise sqlstate 'PT400';
    end case;
  end if;
  return coalesce(result,'[]');
end $$;
revoke all on function public.scope_read from public, anon;
grant execute on function public.scope_read to authenticated;

-- One RPC = one transaction. Parent lock also serializes sequence allocation.
create function public.scope_write(op text, org uuid, project uuid, change_id uuid, payload jsonb)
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
  if auth.uid() is null then raise sqlstate 'PT401'; end if;
  select role into member_role from public.memberships
    where organization_id = org and user_id = auth.uid() and active for share;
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
revoke all on function public.scope_write from public, anon;
grant execute on function public.scope_write to authenticated;
grant create on schema public to scope_writer;
alter function public.scope_write owner to scope_writer;
revoke create on schema public from scope_writer;
