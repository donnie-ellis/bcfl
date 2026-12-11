-- Row level security: what a commissioner, a team owner, and an anonymous
-- caller can each read and write.

begin;
create extension if not exists pgtap with schema extensions;

select plan(29);

-- ============================================================
-- Fixtures (as postgres): one commissioner, two owners, three teams
-- (team 9003 has no owner), one draft, a few players.
-- ============================================================
insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000c001', 'commish@test.local'),
    ('00000000-0000-0000-0000-00000000a001', 'alice@test.local'),
    ('00000000-0000-0000-0000-00000000b001', 'bob@test.local');

update public.profiles set role = 'commissioner' where id = '00000000-0000-0000-0000-00000000c001';

insert into public.teams (id, league_id, name, draft_position) values
    (9001, (select id from public.leagues), 'Alice FC', 1),
    (9002, (select id from public.leagues), 'Bob United', 2),
    (9003, (select id from public.leagues), 'Unowned', 3);

insert into public.team_members (team_id, user_id) values
    (9001, '00000000-0000-0000-0000-00000000a001'),
    (9002, '00000000-0000-0000-0000-00000000b001');

insert into public.players (id, sleeper_id, full_name, position) values
    (99001, 'test-1', 'Player One', 'QB'),
    (99002, 'test-2', 'Player Two', 'RB');

insert into public.drafts (id, league_id, name, rounds, total_picks) values
    (8001, (select id from public.leagues), 'RLS Draft', 1, 3);

insert into public.picks (id, draft_id, team_id, pick_number, round_number, total_pick_number) values
    (7001, 8001, 9001, 1, 1, 1),
    (7002, 8001, 9002, 2, 1, 2),
    (7003, 8001, 9003, 3, 1, 3);

insert into public.draft_players (draft_id, player_id, is_picked) values (8001, 99001, false);

create function pg_temp.login_as(uid uuid) returns void language plpgsql as $$
begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
        json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end;
$$;

-- ============================================================
-- Team owner (alice)
-- ============================================================
select pg_temp.login_as('00000000-0000-0000-0000-00000000a001');

select is(
    (select count(*)::int from public.teams where id in (9001, 9002, 9003)),
    3,
    'owner can read every team'
);

select isnt_empty(
    $$ select 1 from public.players_with_adp where id = 99001 $$,
    'owner can read players_with_adp'
);

select throws_ok(
    $$ insert into public.teams (league_id, name) values ((select id from public.leagues), 'Rogue') $$,
    '42501', null,
    'owner cannot create a team'
);

update public.teams set name = 'Hacked' where id = 9002;
select is(
    (select name from public.teams where id = 9002),
    'Bob United',
    'owner cannot rename another team'
);

update public.leagues set name = 'Hacked League';
select isnt(
    (select name from public.leagues),
    'Hacked League',
    'owner cannot rename the league'
);

select throws_ok(
    $$ insert into public.drafts (league_id, name, rounds, total_picks)
       values ((select id from public.leagues), 'Rogue Draft', 1, 1) $$,
    '42501', null,
    'owner cannot create a draft'
);

select throws_ok(
    $$ insert into public.team_members (team_id, user_id)
       values (9003, '00000000-0000-0000-0000-00000000a001') $$,
    '42501', null,
    'owner cannot assign themselves to another team'
);

select throws_ok(
    $$ insert into public.player_adp (player_id, draft_id, source_id, adp) values (99001, 8001, 1, 1.0) $$,
    '42501', null,
    'owner cannot write ADP'
);

-- profiles
update public.profiles set display_name = 'Alice' where id = '00000000-0000-0000-0000-00000000a001';
select is(
    (select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000a001'),
    'Alice',
    'owner can edit their own display name'
);

select throws_ok(
    $$ update public.profiles set role = 'commissioner' where id = '00000000-0000-0000-0000-00000000a001' $$,
    '42501', null,
    'owner cannot promote themselves to commissioner'
);

update public.profiles set display_name = 'Not Bob' where id = '00000000-0000-0000-0000-00000000b001';
select is(
    (select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000b001'),
    null,
    'owner cannot edit someone else''s profile'
);

-- picks (direct table writes, outside submit_draft_pick)
update public.picks set player_id = 99001, is_picked = true where id = 7001;
select is(
    (select player_id from public.picks where id = 7001),
    99001,
    'owner can update a pick belonging to their team'
);

update public.picks set player_id = 99002, is_picked = true where id = 7002;
select is(
    (select player_id from public.picks where id = 7002),
    null,
    'owner cannot update a pick belonging to another team'
);

select throws_ok(
    $$ update public.picks set team_id = 9002 where id = 7001 $$,
    '42501', null,
    'owner cannot hand their pick to another team'
);

select throws_ok(
    $$ insert into public.picks (draft_id, team_id, pick_number, round_number, total_pick_number)
       values (8001, 9001, 4, 2, 4) $$,
    '42501', null,
    'owner cannot insert picks'
);

-- draft_players: owner picks go through submit_draft_pick, never direct writes
select throws_ok(
    $$ insert into public.draft_players (draft_id, player_id, is_picked) values (8001, 99002, true) $$,
    '42501', null,
    'owner cannot mark a player drafted directly in draft_players'
);

update public.draft_players set is_picked = true where draft_id = 8001 and player_id = 99001;
select is(
    (select is_picked from public.draft_players where draft_id = 8001 and player_id = 99001),
    false,
    'owner cannot update draft_players'
);

delete from public.draft_players where draft_id = 8001 and player_id = 99001;
select isnt_empty(
    $$ select 1 from public.draft_players where draft_id = 8001 and player_id = 99001 $$,
    'owner cannot delete draft_players'
);

-- ============================================================
-- Commissioner
-- ============================================================
select pg_temp.login_as('00000000-0000-0000-0000-00000000c001');

select lives_ok(
    $$ insert into public.teams (id, league_id, name) values (9004, (select id from public.leagues), 'Expansion') $$,
    'commissioner can create a team'
);

update public.leagues set name = 'Renamed League';
select is(
    (select name from public.leagues),
    'Renamed League',
    'commissioner can rename the league'
);

select lives_ok(
    $$ insert into public.team_members (team_id, user_id)
       values (9003, '00000000-0000-0000-0000-00000000b001') $$,
    'commissioner can assign an owner to a team'
);

update public.picks set player_id = 99002, is_picked = true where id = 7002;
select is(
    (select player_id from public.picks where id = 7002),
    99002,
    'commissioner can update any team''s pick'
);

select lives_ok(
    $$ insert into public.draft_players (draft_id, player_id, is_picked) values (8001, 99002, true) $$,
    'commissioner can insert draft_players'
);

update public.draft_players set is_picked = true where draft_id = 8001 and player_id = 99001;
select is(
    (select is_picked from public.draft_players where draft_id = 8001 and player_id = 99001),
    true,
    'commissioner can update draft_players'
);

delete from public.draft_players where draft_id = 8001 and player_id = 99002;
select is_empty(
    $$ select 1 from public.draft_players where draft_id = 8001 and player_id = 99002 $$,
    'commissioner can delete draft_players'
);

-- ============================================================
-- Anonymous (anon holds no privileges in public, so every query is denied
-- outright rather than filtered to no rows)
-- ============================================================
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;

select throws_ok(
    $$ select 1 from public.teams $$,
    '42501', null,
    'anon cannot read teams'
);

select throws_ok(
    $$ select 1 from public.profiles $$,
    '42501', null,
    'anon cannot read profiles (emails)'
);

select throws_ok(
    $$ select 1 from public.players_with_adp $$,
    '42501', null,
    'anon cannot read players_with_adp'
);

select throws_ok(
    $$ insert into public.draft_players (draft_id, player_id, is_picked) values (8001, 99002, true) $$,
    '42501', null,
    'anon cannot write draft_players'
);

select * from finish();
rollback;
