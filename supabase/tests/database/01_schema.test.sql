-- Schema-wide invariants: RLS coverage, policy targets, SECURITY DEFINER
-- hygiene, and the auth.users -> profiles trigger.

begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

-- ============================================================
-- RLS / policy coverage
-- ============================================================
select is_empty(
    $$ select tablename from pg_tables where schemaname = 'public' and not rowsecurity $$,
    'every public table has row level security enabled'
);

select is_empty(
    $$ select tablename, policyname from pg_policies
       where schemaname = 'public' and (roles && array['anon', 'public']::name[]) $$,
    'no public-schema policy applies to anon or public'
);

select is_empty(
    $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'v'
         and not coalesce(c.reloptions @> array['security_invoker=true'], false) $$,
    'every public view is security_invoker (respects RLS)'
);

select is_empty(
    $$ select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosecdef
         and not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false) $$,
    'every SECURITY DEFINER function in public pins its search_path'
);

-- ============================================================
-- handle_new_user: every auth user gets a profile
-- ============================================================
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000000e1', 'new@test.local', '{"display_name": "New Person"}');

select results_eq(
    $$ select email, display_name, role from public.profiles
       where id = '00000000-0000-0000-0000-0000000000e1' $$,
    $$ values ('new@test.local'::text, 'New Person'::text, 'manager'::text) $$,
    'new auth user gets a manager profile carrying email and display_name'
);

insert into public.teams (id, league_id, name) values (9101, (select id from public.leagues), 'Cascade FC');
insert into public.team_members (team_id, user_id) values (9101, '00000000-0000-0000-0000-0000000000e1');

delete from auth.users where id = '00000000-0000-0000-0000-0000000000e1';

select is_empty(
    $$ select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000e1' $$,
    'deleting an auth user deletes their profile'
);

select is_empty(
    $$ select 1 from public.team_members where user_id = '00000000-0000-0000-0000-0000000000e1' $$,
    'deleting an auth user removes their team memberships'
);

-- ============================================================
-- Single-league model
-- ============================================================
select is(
    (select count(*)::int from public.leagues),
    1,
    'exactly one league exists after migrations'
);

select throws_ok(
    $$ insert into public.leagues (name) values ('Second League') $$,
    'P0001',
    'Only one league is allowed',
    'inserting a second league is rejected'
);

-- ============================================================
-- Realtime
-- ============================================================
select isnt_empty(
    $$ select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'picks' $$,
    'picks is published to supabase_realtime (live draft board)'
);

select * from finish();
rollback;
