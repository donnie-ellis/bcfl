import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { DELETE, GET } from './route';
import { GET as getPicks } from './picks/route';
import { GET as getStatus } from './status/route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const ctx = params({ draftId: '7' });

beforeEach(quietConsole);

describe('GET /api/db/draft/[draftId]', () => {
  it('returns the draft with its picks', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { id: 7, name: 'D' } });
    sb.respond('picks', { data: [{ id: 1 }] });

    const res = await GET(request('/api/db/draft/7'), ctx);

    expect(await res.json()).toEqual({ id: 7, name: 'D', picks: [{ id: 1 }] });
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(sb.queries('drafts')[0]).toContainEqual(['eq', ['id', 7]]);
  });

  it('500s when the draft query fails', async () => {
    mockServerSupabase().respond('drafts', { error: { message: 'boom' } });
    expect((await GET(request('/api/db/draft/7'), ctx)).status).toBe(500);
  });

  it('500s when the picks query fails', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { id: 7 } });
    sb.respond('picks', { error: { message: 'boom' } });
    expect((await GET(request('/api/db/draft/7'), ctx)).status).toBe(500);
  });
});

describe('DELETE /api/db/draft/[draftId]', () => {
  const del = () => DELETE(request('/api/db/draft/7', { method: 'DELETE' }), ctx);

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await del()).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner(false);
    expect((await del()).status).toBe(403);
    expect(sb.client.rpc).not.toHaveBeenCalled();
  });

  it('deletes via the delete_draft RPC', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();

    expect((await del()).status).toBe(200);
    expect(sb.client.rpc).toHaveBeenCalledWith('delete_draft', { p_draft_id: 7 });
  });

  it('500s when the RPC fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respondRpc('delete_draft', { error: { message: 'boom' } });
    expect((await del()).status).toBe(500);
  });
});

describe('GET /api/db/draft/[draftId]/picks', () => {
  it('returns picks ordered by overall pick number', async () => {
    const sb = mockServerSupabase();
    sb.respond('picks', { data: [{ id: 1 }, { id: 2 }] });

    const res = await getPicks(request('/api/db/draft/7/picks'), ctx);

    expect(await res.json()).toEqual([{ id: 1 }, { id: 2 }]);
    expect(sb.queries('picks')[0]).toEqual(expect.arrayContaining([
      ['eq', ['draft_id', 7]],
      ['order', ['total_pick_number', { ascending: true }]],
    ]));
  });

  it('500s on a query error', async () => {
    mockServerSupabase().respond('picks', { error: { message: 'boom' } });
    expect((await getPicks(request('/api/db/draft/7/picks'), ctx)).status).toBe(500);
  });
});

describe('GET /api/db/draft/[draftId]/status', () => {
  const status = (teamId?: string) =>
    getStatus(request('/api/db/draft/7/status', { headers: teamId ? { 'X-Team-Id': teamId } : {} }), ctx);

  it('reports who is on the clock, who is next, and picks until the caller’s turn', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { id: 7, current_pick: 3 } });
    sb.respond('picks',
      { data: { teams: { name: 'Current' } } },
      { data: { teams: { name: 'Next' } } },
      { data: [{ total_pick_number: 5 }] },
    );

    const res = await status('11');

    expect(await res.json()).toEqual({ currentDrafter: 'Current', nextDrafter: 'Next', picksUntilNextTurn: 2 });
    expect(sb.queries('picks')[2]).toContainEqual(['eq', ['team_id', 11]]);
  });

  it('reports null picks-until-turn when the team has no picks left', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { id: 7, current_pick: 3 } });
    sb.respond('picks', { data: null }, { data: null }, { data: [] });

    const res = await status();

    expect(await res.json()).toEqual({ picksUntilNextTurn: null });
    expect(sb.queries('picks')[2]).toContainEqual(['eq', ['team_id', 0]]);
  });

  it('500s when the draft has not started', async () => {
    mockServerSupabase().respond('drafts', { data: { id: 7, current_pick: null } });
    expect((await status()).status).toBe(500);
  });

  it.each([0, 1, 2])('500s when pick query #%i fails', async (failing) => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { id: 7, current_pick: 3 } });
    sb.respond('picks', ...[0, 1, 2].map(i => (i === failing ? { error: { message: 'boom' } } : { data: [] })));
    expect((await status()).status).toBe(500);
  });

  it('500s when the draft query fails', async () => {
    mockServerSupabase().respond('drafts', { error: { message: 'boom' } });
    expect((await status()).status).toBe(500);
  });
});
