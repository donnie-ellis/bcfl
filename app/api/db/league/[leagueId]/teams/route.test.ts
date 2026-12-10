import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { DELETE, GET, POST } from './route';
import { GET as getPlayers } from '../players/route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const ctx = params({ leagueId: '1' });

beforeEach(quietConsole);

describe('GET /api/db/league/[leagueId]/teams', () => {
  it('returns teams with their members flattened from profiles', async () => {
    mockServerSupabase().respond('teams', {
      data: [{
        id: 10,
        name: 'Alice FC',
        team_members: [
          { user_id: 'a', role: 'owner', profiles: { display_name: 'Alice', email: 'a@x', avatar_url: 'a.png' } },
          { user_id: 'b', role: 'co_owner', profiles: null },
        ],
      }],
    });

    const teams = await (await GET(request('/api/db/league/1/teams'), ctx)).json();

    expect(teams).toEqual([{
      id: 10,
      name: 'Alice FC',
      members: [
        { user_id: 'a', role: 'owner', display_name: 'Alice', email: 'a@x', avatar_url: 'a.png' },
        { user_id: 'b', role: 'co_owner', display_name: null, avatar_url: null },
      ],
    }]);
  });

  it('500s on a query error', async () => {
    mockServerSupabase().respond('teams', { error: { message: 'boom' } });
    expect((await GET(request('/api/db/league/1/teams'), ctx)).status).toBe(500);
  });
});

describe('POST /api/db/league/[leagueId]/teams', () => {
  const post = (b: object) => POST(request('/api/db/league/1/teams', { method: 'POST', body: b }), ctx);

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await post([])).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await post([])).status).toBe(403);
  });

  it('upserts teams into this league and returns them', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('teams', { data: [{ id: 10, name: 'New' }] });

    const res = await post([{ name: 'New' }, { id: 3, name: 'Old' }]);

    expect(await res.json()).toEqual({ message: 'Teams saved successfully', data: [{ id: 10, name: 'New' }] });
    expect(sb.queries('teams')[0]).toContainEqual(
      ['upsert', [[{ name: 'New', league_id: 1 }, { id: 3, name: 'Old', league_id: 1 }]]],
    );
  });

  it('500s when the upsert fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('teams', { error: { message: 'boom' } });
    expect((await post([{ name: 'x' }])).status).toBe(500);
  });
});

describe('DELETE /api/db/league/[leagueId]/teams', () => {
  const del = () => DELETE(request('/api/db/league/1/teams', { method: 'DELETE', body: { teamId: 10 } }), ctx);

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await del()).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await del()).status).toBe(403);
  });

  it('deletes the team scoped to this league', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();

    expect((await del()).status).toBe(200);
    expect(sb.queries('teams')[0]).toEqual(expect.arrayContaining([
      ['delete', []],
      ['eq', ['id', 10]],
      ['eq', ['league_id', 1]],
    ]));
  });

  it('500s when the delete fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('teams', { error: { message: 'boom' } });
    expect((await del()).status).toBe(500);
  });
});

describe('GET /api/db/league/[leagueId]/players', () => {
  const get = (query = '') => getPlayers(request(`/api/db/league/1/players${query}`), ctx);
  const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i }));

  it('pages through every player', async () => {
    const sb = mockServerSupabase();
    sb.respond('players', { count: 1200, data: page(0, 1000) }, { data: page(1000, 200) });

    expect(await (await get()).json()).toHaveLength(1200);
    expect(sb.queries('draft_players')).toHaveLength(0);
  });

  it('merges draft status when draftId is given', async () => {
    const sb = mockServerSupabase();
    sb.respond('players', { count: 2, data: page(1, 2) });
    sb.respond('draft_players', {
      data: [{ player_id: 1, is_picked: true, average_pick: 3.5, average_round: 1.2, percent_drafted: 90 }],
    });

    const players = await (await get('?draftId=7')).json();

    expect(players).toEqual([
      { id: 1, is_drafted: true, average_draft_position: 3.5, average_round: 1.2, percent_drafted: 90 },
      { id: 2, is_drafted: false, average_draft_position: null, average_round: null, percent_drafted: null },
    ]);
    expect(sb.queries('draft_players')[0]).toContainEqual(['eq', ['draft_id', 7]]);
  });

  it('falls back to the first page length without a count, and treats a null page as empty', async () => {
    const sb = mockServerSupabase();
    sb.respond('players', { count: null, data: page(0, 2) });
    expect(await (await get()).json()).toHaveLength(2);

    mockServerSupabase().respond('players', { count: 1001, data: page(0, 1000) }, { data: null });
    expect(await (await get()).json()).toHaveLength(1000);
  });

  it.each([
    ['the first page', [{ error: { message: 'x' } }], []],
    ['a later page', [{ count: 1001, data: page(0, 1000) }, { error: { message: 'x' } }], []],
    ['the draft lookup', [{ count: 1, data: page(0, 1) }], [{ error: { message: 'x' } }]],
  ])('500s when %s fails', async (_label, players, draftPlayers) => {
    const sb = mockServerSupabase();
    sb.respond('players', ...players);
    sb.respond('draft_players', ...draftPlayers);
    expect((await get('?draftId=7')).status).toBe(500);
  });
});
