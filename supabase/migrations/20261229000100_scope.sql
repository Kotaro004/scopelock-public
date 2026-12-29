-- Only the mutation function assumes this role. It owns no tables.
create role scope_writer nologin nobypassrls;
grant scope_writer to postgres;
grant usage on schema public, auth to scope_writer;
grant execute on function auth.uid() to scope_writer;

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) > 0),
  created_at timestamptz not null default clock_timestamp()
);
create table public.clients (
  organization_id uuid not null references public.organizations,
  id uuid not null default gen_random_uuid(),
  name text not null check (length(name) > 0),
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id, id)
);
create table public.memberships (
  organization_id uuid not null references public.organizations,
  user_id uuid not null references auth.users,
  role text not null check (role in ('agency','client')),
  client_id uuid,
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,user_id),
  foreign key (organization_id,client_id) references public.clients,
  check ((role = 'client') = (client_id is not null))
);
create index active_memberships on public.memberships(user_id,organization_id) where active;
create index memberships_by_client on public.memberships(organization_id,client_id);

create table public.projects (
  organization_id uuid not null,
  id uuid not null default gen_random_uuid(),
  client_id uuid not null,
  name text not null check (length(name) <= 160 and name ~ '\S'),
  base_budget_cents bigint not null check (base_budget_cents >= 0),
  budget_cents bigint not null check (budget_cents between base_budget_cents and 9007199254740991),
  base_due_date date not null check (base_due_date >= date '0001-01-01'),
  due_date date not null check (due_date between base_due_date and date '9999-12-31'),
  created_at timestamptz not null default clock_timestamp(),
  last_sequence bigint not null default 0,
  primary key (organization_id,id),
  foreign key (organization_id,client_id) references public.clients
);
create index projects_by_client on public.projects(organization_id,client_id,created_at,id);

create table public.changes (
  organization_id uuid not null,
  project_id uuid not null,
  id uuid not null default gen_random_uuid(),
  title text not null check (length(title) <= 160 and title ~ '\S'),
  scope text not null check (length(scope) <= 5000 and scope ~ '\S'),
  extra_cents bigint not null check (extra_cents between 0 and 9007199254740991),
  extra_days integer not null check (extra_days between 0 and 3650),
  status text not null default 'draft' check (status in ('draft','submitted','approved','rejected')),
  reason text check (length(reason) <= 1000 and reason ~ '\S'),
  created_at timestamptz not null default clock_timestamp(),
  primary key (organization_id,project_id,id),
  foreign key (organization_id,project_id) references public.projects,
  check ((status = 'rejected') = (reason is not null))
);
create index changes_by_status on public.changes(organization_id,project_id,status,created_at,id);

create table public.audit_events (
  organization_id uuid not null,
  project_id uuid not null,
  sequence bigint not null check (sequence > 0),
  change_id uuid,
  actor_id uuid not null default auth.uid() references auth.users,
  occurred_at timestamptz not null default clock_timestamp(),
  kind text not null check (kind in ('project_created','drafted','submitted','approved','rejected')),
  snapshot jsonb not null,
  primary key (organization_id,project_id,sequence),
  foreign key (organization_id,project_id) references public.projects,
  foreign key (organization_id,project_id,change_id) references public.changes,
  check ((kind = 'project_created') = (change_id is null))
);
create unique index one_decision on public.audit_events(organization_id,project_id,change_id)
  where kind in ('approved','rejected');

do $$
declare t text;
begin
  foreach t in array array['organizations','clients','memberships','projects','changes','audit_events'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('alter table public.%I force row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated, scope_writer',t);
  end loop;
end $$;

-- SELECT FOR SHARE requires UPDATE privilege on at least one column.
grant update(active) on public.memberships to scope_writer;
grant insert on public.projects, public.changes, public.audit_events to scope_writer;
grant update(budget_cents,due_date,last_sequence) on public.projects to scope_writer;
grant update(status,reason) on public.changes to scope_writer;

create policy self on public.memberships for select
  using (user_id = (select auth.uid()) and active);
create policy lock_self on public.memberships for update to scope_writer
  using (user_id = (select auth.uid()) and active) with check (false);
create policy member on public.organizations for select using (
  exists (select from public.memberships m where m.organization_id = organizations.id)
);
create policy directory on public.clients for select using (
  exists (select from public.memberships m where m.organization_id = clients.organization_id
    and m.role = 'agency')
);
create policy visible_project on public.projects for select using (
  exists (select from public.memberships m where m.organization_id = projects.organization_id
    and (m.role = 'agency' or m.client_id = projects.client_id))
);
create policy new_project on public.projects for insert to scope_writer with check (
  exists (select from public.clients c where c.organization_id = projects.organization_id and c.id = projects.client_id)
);
create policy update_project on public.projects for update to scope_writer using (
  exists (select from public.memberships m where m.organization_id = projects.organization_id
    and (m.role = 'agency' or m.client_id = projects.client_id))
);
create policy visible_change on public.changes for select using (
  exists (select from public.projects p where p.organization_id = changes.organization_id and p.id = changes.project_id)
  and (status <> 'draft' or exists (select from public.memberships m
    where m.organization_id = changes.organization_id and m.role = 'agency'))
);
create policy new_change on public.changes for insert to scope_writer with check (
  status = 'draft' and exists (select from public.memberships m
    where m.organization_id = changes.organization_id and m.role = 'agency')
);
create policy transition on public.changes for update to scope_writer using (
  exists (select from public.projects p where p.organization_id = changes.organization_id and p.id = changes.project_id)
) with check (
  exists (select from public.memberships m where m.organization_id = changes.organization_id
    and ((m.role = 'agency' and status = 'submitted') or (m.role = 'client' and status in ('approved','rejected'))))
);
create policy history on public.audit_events for select using (
  exists (select from public.projects p where p.organization_id = audit_events.organization_id and p.id = audit_events.project_id)
  and (change_id is null or exists (select from public.changes c
    where c.organization_id = audit_events.organization_id and c.project_id = audit_events.project_id and c.id = audit_events.change_id))
);
create policy record_event on public.audit_events for insert to scope_writer with check (
  actor_id = (select auth.uid()) and exists (select from public.projects p
    where p.organization_id = audit_events.organization_id and p.id = audit_events.project_id)
);
