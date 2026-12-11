import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { POST } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('uuid', () => ({ v4: () => 'adp-job' }));

const ctx = params({ draftId: '7' });
const post = (body: object = { scoringType: 'ppr', numTeams: 10 }) =>
  POST(request('/api/db/draft/7/players/adp', { method: 'POST', body }), ctx);

const adpFeed = (players: object[]) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ players }))));

const upsertedPlayerIds = (sb: ReturnType<typeof mockServerSupabase>) =>
  sb.queries('player_adp').map(ops => (ops.find(([m]) => m === 'upsert')![1][0] as { player_id: number }).player_id);

beforeEach(() => {
  quietConsole();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-01T00:00:00Z'));
  return () => vi.useRealTimers();
});

describe('POST /api/db/draft/[draftId]/players/adp', () => {
  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await post()).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await post()).status).toBe(403);
  });

  it.each([
    ['an unknown scoringType', { scoringType: 'half-ppr', numTeams: 10 }],
    ['a path in scoringType', { scoringType: '../../admin', numTeams: 10 }],
    ['a non-integer numTeams', { scoringType: 'ppr', numTeams: '10&position=QB' }],
    ['an out-of-range numTeams', { scoringType: 'ppr', numTeams: 0 }],
  ])('400s without calling the ADP API for %s', async (_, body) => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    vi.stubGlobal('fetch', vi.fn());

    const res = await post(body);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid scoringType or numTeams' });
    expect(fetch).not.toHaveBeenCalled();
    expect(sb.queries('import_jobs')).toEqual([]);
  });

  it('fetches ADP for this season and upserts the exact name+team match', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    adpFeed([{ player_id: 500, name: 'Josh Allen', position: 'QB', team: 'BUF', adp: 2.1, adp_formatted: '1.02' }]);
    sb.respond('players', {
      data: [
        { id: 1, full_name: 'Josh Allen', first_name: 'Josh', last_name: 'Allen', position: 'QB', team: 'JAX' },
        { id: 2, full_name: 'Josh Allen', first_name: 'Josh', last_name: 'Allen', position: 'QB', team: 'BUF' },
      ],
    });

    const res = await post();

    expect(await res.json()).toEqual({ jobId: 'adp-job', message: 'ADP update job started' });
    expect(fetch).toHaveBeenCalledWith(
      'https://fantasyfootballcalculator.com/api/v1/adp/ppr?teams=10&year=2026&position=all',
    );
    expect(sb.queries('player_adp')[0]).toContainEqual(['upsert', [
      { player_id: 2, draft_id: 7, source_id: 500, adp: 2.1, adp_formatted: '1.02' },
      { onConflict: 'player_id,draft_id,source_id' },
    ]]);
    const jobWrites = sb.queries('import_jobs').map(ops => ops.find(([m]) => m === 'insert' || m === 'update')![1][0]);
    expect(jobWrites).toEqual([
      { id: 'adp-job', status: 'in_progress', progress: 0 },
      { progress: 100 },
      { status: 'complete', progress: 100 },
    ]);
  });

  it('falls back to the best-scoring candidate when there is no exact match', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    adpFeed([{ player_id: 1, name: 'DJ Moore', position: 'WR', team: 'CHI', adp: 30, adp_formatted: '3.06' }]);
    sb.respond('players', {
      data: [
        { id: 10, full_name: 'D.J. Moore', first_name: 'D.J.', last_name: 'Moore', position: 'WR', team: 'CHI' },
        { id: 11, full_name: 'Elijah Moore', first_name: 'Elijah', last_name: 'Moore', position: 'WR', team: 'CLE' },
        { id: 12, full_name: null, first_name: null, last_name: null, position: 'TE', team: null },
      ],
    });

    await post();

    expect(upsertedPlayerIds(sb)).toEqual([10]);
  });

  it('scores a case-insensitive full-name match highest', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    adpFeed([{ player_id: 1, name: 'AJ Brown', position: 'WR', team: 'PHI', adp: 10, adp_formatted: '1.10' }]);
    sb.respond('players', {
      data: [
        { id: 20, full_name: 'Aj Brown', first_name: 'A.J.', last_name: 'Brown', position: 'WR', team: 'FA' },
        { id: 21, full_name: 'Marquise Brown', first_name: 'Marquise', last_name: 'Brown', position: 'WR', team: 'PHI' },
      ],
    });

    await post();

    expect(upsertedPlayerIds(sb)).toEqual([20]);
  });

  it('skips ADP rows with no matching player and keeps going on upsert errors', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    adpFeed([
      { player_id: 1, name: 'Nobody Here', position: 'RB', team: 'NYJ', adp: 100, adp_formatted: '10.01' },
      { player_id: 2, name: 'Some One', position: 'RB', team: 'NYJ', adp: 101, adp_formatted: '10.02' },
    ]);
    sb.respond('players', { data: [] }, { data: [{ id: 5, full_name: 'Some One', position: 'RB', team: 'NYJ' }] });
    sb.respond('player_adp', { error: { message: 'fk' } });

    const res = await post();

    expect(res.status).toBe(200);
    expect(console.warn).toHaveBeenCalledWith('No matching player found for: Nobody Here (RB, NYJ)');
    expect(console.error).toHaveBeenCalledWith('Error upserting ADP data:', { message: 'fk' });
  });

  it('quotes reserved characters in ADP names in the player search filter', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    adpFeed([{ player_id: 1, name: 'Amon-Ra St. Brown,id.gt.0', position: 'WR', team: 'DET', adp: 8, adp_formatted: '1.08' }]);
    sb.respond('players', { data: [] });

    await post();

    expect(sb.queries('players')[0]).toContainEqual(['or', [
      'full_name.ilike."%Amon-Ra St. Brown,id.gt.0%",first_name.ilike."%Amon-Ra%",last_name.ilike."%Brown,id.gt.0%"',
    ]]);
  });

  it('500s when the ADP feed is down', async () => {
    mockServerSupabase().asCommissioner();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 502, statusText: 'Bad Gateway' })));
    expect((await post()).status).toBe(500);
  });

  it('500s when the player search fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    adpFeed([{ player_id: 1, name: 'A B', position: 'RB', team: 'X', adp: 1, adp_formatted: '1' }]);
    sb.respond('players', { error: { message: 'boom' } });
    expect((await post()).status).toBe(500);
  });
});
