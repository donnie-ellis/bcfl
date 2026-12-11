import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole, USER } from '@/test/route';
import { params, request } from '@/test/http';
import { DELETE, GET, POST } from './route';
import { PUT as setKeeper } from './setKeeper/route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const ctx = params({ draftId: '7' });
const post = (b: object) => POST(request('/api/db/draft/7/pick', { method: 'POST', body: b }), ctx);
const del = (b: object) => DELETE(request('/api/db/draft/7/pick', { method: 'DELETE', body: b }), ctx);

beforeEach(quietConsole);

describe('GET /api/db/draft/[draftId]/pick', () => {
  it('returns the pick that is on the clock', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { current_pick: 4 } });
    sb.respond('picks', { data: { id: 40, total_pick_number: 4 } });

    const res = await GET(request('/api/db/draft/7/pick'), ctx);

    expect(await res.json()).toEqual({ id: 40, total_pick_number: 4 });
    expect(sb.queries('picks')[0]).toContainEqual(['eq', ['total_pick_number', 4]]);
  });

  it('500s when the draft lookup fails', async () => {
    mockServerSupabase().respond('drafts', { error: { message: 'boom' } });
    expect((await GET(request('/api/db/draft/7/pick'), ctx)).status).toBe(500);
  });

  it('500s when the pick lookup fails', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { current_pick: 4 } });
    sb.respond('picks', { error: { message: 'boom' } });
    expect((await GET(request('/api/db/draft/7/pick'), ctx)).status).toBe(500);
  });
});

describe('POST /api/db/draft/[draftId]/pick', () => {
  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(401);
  });

  it("lets a team owner make their team's pick", async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } }, { data: null }, { data: { id: 1, player: { id: 2 } } });
    sb.respond('team_members', { data: { id: 99 } });

    const res = await post({ pickId: 1, playerId: 2 });

    expect(await res.json()).toEqual({ message: 'Pick submitted successfully', pick: { id: 1, player: { id: 2 } } });
    expect(sb.client.rpc).toHaveBeenCalledWith('submit_draft_pick', {
      p_draft_id: 7, p_pick_id: 1, p_player_id: 2, p_picked_by: USER.id,
    });
    // Owners don't need the commissioner lookup.
    expect(sb.queries('profiles')).toHaveLength(0);
  });

  it('lets the commissioner pick for any team', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } });
    sb.asCommissioner();

    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(200);
    expect(sb.client.rpc).toHaveBeenCalled();
  });

  it('403s for someone who neither owns the team nor is commissioner', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } });
    sb.asCommissioner(false);

    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(403);
    expect(sb.client.rpc).not.toHaveBeenCalled();
  });

  it('500s when the pick is not found', async () => {
    mockServerSupabase().respond('picks', { error: { message: 'not found' } });
    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(500);
  });

  it('500s when the RPC fails', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } });
    sb.respond('team_members', { data: { id: 99 } });
    sb.respondRpc('submit_draft_pick', { error: { message: 'taken' } });
    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(500);
  });

  it('500s when re-reading the pick fails', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } }, { data: null }, { error: { message: 'boom' } });
    sb.respond('team_members', { data: { id: 99 } });
    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(500);
  });

  it('409s without calling the RPC when the player is already drafted (#27)', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } }, { data: { id: 3 } });
    sb.respond('team_members', { data: { id: 99 } });

    const res = await post({ pickId: 1, playerId: 2 });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'That player has already been drafted.' });
    expect(sb.queries('picks')[1]).toEqual(expect.arrayContaining([
      ['eq', ['draft_id', 7]],
      ['eq', ['player_id', 2]],
    ]));
    expect(sb.client.rpc).not.toHaveBeenCalled();
  });

  it('500s when the already-drafted lookup fails', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } }, { error: { message: 'boom' } });
    sb.respond('team_members', { data: { id: 99 } });
    expect((await post({ pickId: 1, playerId: 2 })).status).toBe(500);
  });

  it('409s when the RPC reports the pick was not made (#27)', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: { id: 1, team_id: 10 } });
    sb.respond('team_members', { data: { id: 99 } });
    sb.respondRpc('submit_draft_pick', { data: { success: false, message: 'Failed to submit pick: duplicate key' } });

    const res = await post({ pickId: 1, playerId: 2 });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Failed to submit pick', details: 'Failed to submit pick: duplicate key' });
  });
});

describe('DELETE /api/db/draft/[draftId]/pick', () => {
  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await del({ pickId: 1 })).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await del({ pickId: 1 })).status).toBe(403);
  });

  it('clears the pick and frees the player', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('picks', { data: { player_id: 55 } });

    expect((await del({ pickId: 1 })).status).toBe(200);
    expect(sb.queries('picks')[1]).toContainEqual(
      ['update', [{ player_id: null, is_picked: false, picked_by: null, is_keeper: false }]],
    );
    expect(sb.queries('draft_players')[0]).toEqual(expect.arrayContaining([
      ['update', [{ is_picked: false }]],
      ['eq', ['player_id', 55]],
    ]));
  });

  it('skips draft_players when the pick was empty', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('picks', { data: { player_id: null } });

    expect((await del({ pickId: 1 })).status).toBe(200);
    expect(sb.queries('draft_players')).toHaveLength(0);
  });

  it.each([
    ['the pick lookup', [{ error: { message: 'x' } }], []],
    ['clearing the pick', [{ data: { player_id: 55 } }, { error: { message: 'x' } }], []],
    ['freeing the player', [{ data: { player_id: 55 } }], [{ error: { message: 'x' } }]],
  ])('500s when %s fails', async (_label, picks, draftPlayers) => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('picks', ...picks);
    sb.respond('draft_players', ...draftPlayers);
    expect((await del({ pickId: 1 })).status).toBe(500);
  });
});

describe('PUT /api/db/draft/[draftId]/pick/setKeeper', () => {
  const put = (b: object) => setKeeper(request('/api/db/draft/7/pick/setKeeper', { method: 'PUT', body: b }), ctx);

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await put({ pickId: 1, isKeeper: true })).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await put({ pickId: 1, isKeeper: true })).status).toBe(403);
  });

  it('sets the keeper flag', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();

    expect((await put({ pickId: 1, isKeeper: true })).status).toBe(200);
    expect(sb.queries('picks')[0]).toEqual(expect.arrayContaining([
      ['update', [{ is_keeper: true }]],
      ['eq', ['id', 1]],
      ['eq', ['draft_id', 7]],
    ]));
  });

  it('500s when the update fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('picks', { error: { message: 'boom' } });
    expect((await put({ pickId: 1, isKeeper: true })).status).toBe(500);
  });
});
