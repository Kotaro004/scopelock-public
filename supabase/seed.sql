-- Local disposable accounts only. No hosted project should run this seed.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token,
  recovery_token, email_change, email_change_token_new)
select '00000000-0000-0000-0000-000000000000', ('10000000-0000-4000-8000-00000000000'||n)::uuid,
  'authenticated','authenticated', 'demo'||n||'@example.test',
  extensions.crypt('Local-only-demo-2026', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from generate_series(1,6) n;

insert into auth.identities(user_id, provider_id, provider, identity_data, created_at, updated_at)
select id, id::text, 'email', jsonb_build_object('sub',id,'email',email,'email_verified',true), now(), now()
from auth.users where id between '10000000-0000-4000-8000-000000000001' and '10000000-0000-4000-8000-000000000006';

insert into public.organizations(id,name) values
  ('20000000-0000-4000-8000-000000000001','Agencia Norte'),
  ('20000000-0000-4000-8000-000000000002','Agencia Sur');
insert into public.clients(organization_id,id,name) values
  ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','Nube'),
  ('20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002','Estrella'),
  ('20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003','Luna');
insert into public.memberships(organization_id,user_id,role,client_id)
select ('20000000-0000-4000-8000-00000000000'||org)::uuid,
       ('10000000-0000-4000-8000-00000000000'||usr)::uuid,
       case when client is null then 'agency' else 'client' end,
       ('30000000-0000-4000-8000-00000000000'||client)::uuid
from (values (1,1,null),(1,2,1),(1,3,2),(2,4,null),(2,5,3)) as demo(org,usr,client);
