-- Who a new account is, and what it can reach. Run with `supabase test db`
-- against a local database; everything is rolled back at the end.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(20);

-- ===== every table and function =============================================

select is_empty(
  $$ select relname from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity $$,
  'every table has row level security on');

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and has_function_privilege('anon', p.oid, 'execute') $$,
  'nobody signed out can call a database function');

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
      where p.pronamespace = 'public'::regnamespace
        and p.prorettype = 'pg_catalog.trigger'::regtype
        and has_function_privilege('authenticated', p.oid, 'execute') $$,
  'nobody signed in can call a trigger function');

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.prosecdef
        and not coalesce(p.proconfig::text like '%search_path=%', false) $$,
  'every security definer function pins its search_path');

-- ===== the nightly backup's login ============================================

select is_empty(
  $$ select c.oid::regclass::text from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace,
                               'storage'::regnamespace, 'supabase_migrations'::regnamespace)
        and c.relkind in ('r', 'p') and not has_table_privilege('backup_reader', c.oid, 'select') $$,
  'the backup can read every table it has to hold');

select is_empty(
  $$ select c.oid::regclass::text from pg_class c
      where c.relnamespace in ('public'::regnamespace, 'private'::regnamespace, 'auth'::regnamespace,
                               'storage'::regnamespace, 'supabase_migrations'::regnamespace)
        and c.relkind in ('r', 'p')
        and has_table_privilege('backup_reader', c.oid, 'insert, update, delete, truncate') $$,
  'and can change none of them');

select is_empty(
  $$ select rolname from pg_roles
      where rolname = 'backup_reader' and (rolsuper or rolcreaterole or rolcreatedb) $$,
  'and cannot give itself more');

-- ===== new accounts =========================================================

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'new.person@aavispharma.com', 'first-hash',
        jsonb_build_object(
          'full_name', 'New Person',
          'role', 'admin',
          'department_id', (select id from public.departments order by sort_order limit 1),
          'invited_by', '00000000-0000-4000-8000-000000000001'));

select results_eq(
  $$ select full_name, role::text, status::text, department_id, invited_by from public.profiles
      where id = '00000000-0000-4000-8000-000000000001' $$,
  $$ values ('New Person', 'user', 'pending', null::uuid, null::uuid) $$,
  'a new account is a pending plain user, whatever its metadata says');

select throws_ok(
  $$ insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
     values ('00000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
             'authenticated', 'authenticated', 'someone@example.com', '{}') $$,
  '22023', null, 'an address off the allow-list cannot have an account');

update auth.users set encrypted_password = 'second-hash'
 where id = '00000000-0000-4000-8000-000000000001';

select results_eq(
  $$ select role::text, status::text from public.profiles
      where id = '00000000-0000-4000-8000-000000000001' $$,
  $$ values ('user', 'active') $$,
  'choosing a password makes it active, and still a plain user');

-- Someone else's ticket, to look for below.
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, encrypted_password, raw_user_meta_data)
values ('00000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'other.person@aavispharma.com', now(), 'hash', '{}');
insert into public.tickets (id, subject, description, category, created_by)
values ('00000000-0000-4000-8000-000000000010', 'Not yours', 'Private',
        (select category from public.routing_rules where is_active order by sort_order limit 1),
        '00000000-0000-4000-8000-000000000003');

-- ===== what a plain user can do =============================================

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;

select ok(is_active_user(), 'they count as an active user');
select ok(not is_admin() and not is_agent(), 'and as neither an admin nor an agent');

select throws_ok(
  $$ update public.profiles set role = 'admin' where id = auth.uid() $$,
  '42501', null, 'they cannot change their own role');

select is_empty('select 1 from public.email_allowlist', 'they cannot read the allow-list');
select is_empty('select 1 from public.app_settings', 'they cannot read the settings');
select is_empty(
  $$ select 1 from public.tickets where id = '00000000-0000-4000-8000-000000000010' $$,
  'they cannot see someone else''s ticket');

select throws_ok(
  $$ select public.reorder_departments(array(select id from public.departments)) $$,
  '42501', null, 'they cannot reorder departments');

-- ===== signed out, and disabled =============================================

reset role;
-- As the server, not as them: nobody may change their own status.
select set_config('request.jwt.claims', '', true);
update public.profiles set status = 'disabled' where id = '00000000-0000-4000-8000-000000000001';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is_empty('select 1 from public.departments', 'a disabled account sees nothing');

reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select is_empty('select 1 from public.tickets', 'signed out, no tickets are visible');
select is_empty('select 1 from public.profiles', 'signed out, no people are visible');

reset role;
select * from finish();
rollback;
