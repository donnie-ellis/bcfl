-- Draft RPCs: create_draft_with_picks (snake order), submit_draft_pick
-- (authorization, current_pick advancement, completion), delete_draft.

begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

-- ============================================================
-- Fixtures (as postgres): one commissioner, two owners, three teams
-- (team 9003 has no owner), six players.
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

insert into public.players (id, sleeper_id, full_name, position)
select 99000 + n, 'test-' || n, 'Player ' || n, 'RB' from generate_series(1, 7) n;

create function pg_temp.login_as(uid uuid) returns void language plpgsql as $$
begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims',
        json_build_object('sub', uid, 'role', 'authenticated')::text, true);
end;
$$;

-- Lookups usable from any role (drafts/picks are readable by authenticated).
create function pg_temp.draft_id() returns integer language sql as $$
    select id from public.drafts where name = 'Test Draft'
$$;

create function pg_temp.pick_id(total_pick integer) returns integer language sql as $$
    select id::int from public.picks where draft_id = pg_temp.draft_id() and total_pick_number = total_pick
$$;

create function pg_temp.submit(total_pick integer, player integer) returns jsonb language sql as $$
    select public.submit_draft_pick(pg_temp.draft_id(), pg_temp.pick_id(total_pick), player)
$$;

-- ============================================================
-- create_draft_with_picks
-- ============================================================
select pg_temp.login_as('00000000-0000-0000-0000-00000000a001');

select throws_like(
    $$ select * from public.create_draft_with_picks((select id from public.leagues), 'Rogue Draft', 2, 6,
         '[]'::jsonb, 'pending', '[{"team_id": 9001}, {"team_id": 9002}, {"team_id": 9003}]'::jsonb) $$,
    '%row-level security%',
    'owner cannot create a draft'
);

select pg_temp.login_as('00000000-0000-0000-0000-00000000c001');

select lives_ok(
    $$ select * from public.create_draft_with_picks((select id from public.leagues), 'Test Draft', 2, 6,
         '[]'::jsonb, 'pending', '[{"team_id": 9001}, {"team_id": 9002}, {"team_id": 9003}]'::jsonb) $$,
    'commissioner can create a draft'
);

select results_eq(
    $$ select team_id, round_number, pick_number from public.picks
       where draft_id = pg_temp.draft_id() order by total_pick_number $$,
    $$ values (9001::bigint, 1, 1), (9002, 1, 2), (9003, 1, 3),
              (9003, 2, 1), (9002, 2, 2), (9001, 2, 3) $$,
    'picks are generated in snake order (even rounds reversed)'
);

select results_eq(
    $$ select total_pick_number from public.picks where draft_id = pg_temp.draft_id() order by 1 $$,
    $$ select generate_series(1, 6) $$,
    'total_pick_number runs 1..rounds*teams with no gaps'
);

select is(
    (select current_pick from public.drafts where id = pg_temp.draft_id()),
    1,
    'a new draft starts at pick 1'
);

select lives_ok(
    $$ select * from public.create_draft_with_picks((select id from public.leagues), 'Test Draft', 2, 6,
         '[]'::jsonb, 'pending', '[{"team_id": 9003}, {"team_id": 9002}, {"team_id": 9001}]'::jsonb) $$,
    're-creating a draft with the same name upserts instead of failing'
);

select results_eq(
    $$ select team_id from public.picks where draft_id = pg_temp.draft_id() order by total_pick_number $$,
    $$ values (9003::bigint), (9002), (9001), (9001), (9002), (9003) $$,
    're-creating a draft reassigns picks to the new order without duplicating them'
);

-- Back to the original order for the pick tests below.
select * from public.create_draft_with_picks((select id from public.leagues), 'Test Draft', 2, 6,
    '[]'::jsonb, 'pending', '[{"team_id": 9001}, {"team_id": 9002}, {"team_id": 9003}]'::jsonb);

-- ============================================================
-- submit_draft_pick
-- Order: 1 alice, 2 bob, 3 unowned, 4 unowned, 5 bob, 6 alice
-- ============================================================
select hasnt_function('public', 'submit_draft_pick', array['integer', 'integer', 'integer', 'uuid'],
    'submit_draft_pick no longer takes a caller-supplied picked_by');
select has_function('public', 'submit_draft_pick', array['integer', 'integer', 'integer'],
    'submit_draft_pick takes (draft, pick, player)');

select pg_temp.login_as('00000000-0000-0000-0000-00000000a001');

select is(
    pg_temp.submit(1, 99001) ->> 'success',
    'true',
    'owner can make their own team''s pick'
);

select results_eq(
    $$ select player_id, is_picked, picked_by from public.picks where id = pg_temp.pick_id(1) $$,
    $$ values (99001, true, '00000000-0000-0000-0000-00000000a001'::uuid) $$,
    'the pick row records the player and who picked'
);

select is(
    (select is_picked from public.draft_players where draft_id = pg_temp.draft_id() and player_id = 99001),
    true,
    'the drafted player is marked picked in draft_players'
);

select is(
    (select current_pick from public.drafts where id = pg_temp.draft_id()),
    2,
    'making the current pick advances current_pick'
);

select matches(
    pg_temp.submit(2, 99002) ->> 'message',
    'Not authorized',
    'owner cannot make another team''s pick'
);

select is(
    (select is_picked from public.picks where id = pg_temp.pick_id(2)),
    false,
    'a rejected pick leaves the pick row untouched'
);

select pg_temp.login_as('00000000-0000-0000-0000-00000000b001');

select is(
    pg_temp.submit(2, 99001) ->> 'success',
    'false',
    'a player already drafted cannot be drafted again'
);

-- Commissioner fills pick 4 (unowned team) before pick 3, e.g. a keeper.
select pg_temp.login_as('00000000-0000-0000-0000-00000000c001');

select is(
    pg_temp.submit(2, 99002) ->> 'success',
    'true',
    'commissioner can pick on behalf of any team'
);

select is(
    pg_temp.submit(4, 99004) ->> 'success',
    'true',
    'commissioner can fill a future pick'
);

select is(
    (select current_pick from public.drafts where id = pg_temp.draft_id()),
    3,
    'filling a future pick does not move current_pick'
);

select pg_temp.submit(3, 99003);

select is(
    (select current_pick from public.drafts where id = pg_temp.draft_id()),
    5,
    'current_pick skips over picks that were already filled'
);

-- Alice makes pick 6 out of turn. picked_by comes from the session, so
-- there is no way to claim the pick was made by someone else.
select pg_temp.login_as('00000000-0000-0000-0000-00000000a001');
select pg_temp.submit(6, 99006);

select is(
    (select picked_by from public.picks where id = pg_temp.pick_id(6)),
    '00000000-0000-0000-0000-00000000a001'::uuid,
    'picked_by records the real caller, not the claimed one'
);

select is(
    (select status from public.drafts where id = pg_temp.draft_id())::text,
    'pending',
    'the draft is not completed while picks remain'
);

select pg_temp.login_as('00000000-0000-0000-0000-00000000b001');
select pg_temp.submit(5, 99005);

select results_eq(
    $$ select status::text, current_pick from public.drafts where id = pg_temp.draft_id() $$,
    $$ values ('completed', 7) $$,
    'making the last pick completes the draft and moves current_pick past the end'
);

select pg_temp.login_as('00000000-0000-0000-0000-00000000a001');

select is(
    pg_temp.submit(1, 99007) ->> 'success',
    'false',
    'owner cannot overwrite a pick that has already been made'
);

select is(
    (select player_id from public.picks where id = pg_temp.pick_id(1)),
    99001,
    'a rejected overwrite keeps the original player on the pick'
);

select is_empty(
    $$ select 1 from public.draft_players
       where draft_id = pg_temp.draft_id() and player_id = 99007 and is_picked $$,
    'a rejected overwrite does not mark the new player drafted'
);

-- Corrections go through clearing the pick first (the board's Delete Pick).
select pg_temp.login_as('00000000-0000-0000-0000-00000000c001');

select matches(
    pg_temp.submit(1, 99007) ->> 'message',
    'already been made',
    'commissioner cannot overwrite a made pick either'
);

select pg_temp.login_as('00000000-0000-0000-0000-00000000a001');

-- ============================================================
-- delete_draft
-- ============================================================
select public.delete_draft(pg_temp.draft_id());

select isnt(
    pg_temp.draft_id(),
    null,
    'owner calling delete_draft does not delete the draft'
);

select is(
    (select count(*)::int from public.picks where draft_id = pg_temp.draft_id()),
    6,
    'owner calling delete_draft does not delete picks'
);

select todo('#37: draft_players_write lets an owner''s delete_draft wipe draft_players', 1);
select isnt_empty(
    $$ select 1 from public.draft_players where draft_id = pg_temp.draft_id() $$,
    'owner calling delete_draft does not clear draft_players'
);

select pg_temp.login_as('00000000-0000-0000-0000-00000000c001');

-- Capture the id before deleting; pg_temp.draft_id() returns null afterwards.
create temp table deleted_draft as select pg_temp.draft_id() as id;
grant select on deleted_draft to authenticated;
select public.delete_draft((select id from deleted_draft));

select is_empty(
    $$ select 1 from public.drafts where id = (select id from deleted_draft)
       union all select 1 from public.picks where draft_id = (select id from deleted_draft) $$,
    'commissioner calling delete_draft removes the draft and its picks'
);

select * from finish();
rollback;
