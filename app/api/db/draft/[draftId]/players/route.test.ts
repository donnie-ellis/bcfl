import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { GET } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const ctx = params({ draftId: '7' });
const get = () => GET(request('/api/db/draft/7/players'), ctx);
const page = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: from + i }));

beforeEach(quietConsole);

describe('GET /api/db/draft/[draftId]/players', () => {
  it('flattens each player’s ADP and draft status for this draft', async () => {
    const sb = mockServerSupabase();
    sb.respond('players', {
      count: 2,
      data: [
        {
          id: 1,
          player_adp: [{ adp: 1.5, adp_formatted: '1.02', source_id: 9, draft_id: 7 }],
          draft_players: [{ is_picked: true, percent_drafted: 99 }],
        },
        { id: 2, player_adp: [], draft_players: [] },
      ],
    });

    const players = await (await get()).json();

    expect(players[0]).toMatchObject({ id: 1, adp: 1.5, adp_formatted: '1.02', source_id: 9, draft_id: 7, is_picked: true, percent_drafted: 99 });
    expect(players[1]).toMatchObject({ id: 2, adp: null, adp_formatted: null, source_id: null, draft_id: null, is_picked: false, percent_drafted: null });
    expect(sb.queries('players')[0]).toEqual(expect.arrayContaining([
      ['eq', ['player_adp.draft_id', 7]],
      ['eq', ['draft_players.draft_id', 7]],
      ['range', [0, 999]],
    ]));
  });

  it('pages past PostgREST’s 1000-row cap', async () => {
    const sb = mockServerSupabase();
    sb.respond('players', { count: 2500, data: page(0, 1000) }, { data: page(1000, 1000) }, { data: page(2000, 500) });

    const players = await (await get()).json();

    expect(players).toHaveLength(2500);
    expect(sb.queries('players').map(ops => ops.find(([m]) => m === 'range')![1])).toEqual([
      [0, 999], [1000, 1999], [2000, 2999],
    ]);
  });

  it('falls back to the first page length when no count comes back', async () => {
    mockServerSupabase().respond('players', { count: null, data: page(0, 3) });
    expect(await (await get()).json()).toHaveLength(3);
  });

  it('treats a missing later page as empty', async () => {
    mockServerSupabase().respond('players', { count: 1500, data: page(0, 1000) }, { data: null });
    expect(await (await get()).json()).toHaveLength(1000);
  });

  it('500s when the first page fails', async () => {
    mockServerSupabase().respond('players', { error: { message: 'boom' } });
    expect((await get()).status).toBe(500);
  });

  it('500s when a later page fails', async () => {
    mockServerSupabase().respond('players', { count: 1500, data: page(0, 1000) }, { error: { message: 'boom' } });
    expect((await get()).status).toBe(500);
  });
});
