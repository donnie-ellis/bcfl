import { beforeEach, describe, expect, it, vi } from 'vitest';
import { after } from 'next/server';
import { getJobStatus, importPlayers } from '@/lib/playersImport';
import { getServerSupabaseAdminClient } from '@/lib/serverSupabaseClient';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { request } from '@/test/http';
import { GET, POST, PUT } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/playersImport', () => ({ importPlayers: vi.fn(), getJobStatus: vi.fn() }));
vi.mock('@/lib/serverSupabaseClient', () => ({ getServerSupabaseAdminClient: vi.fn(() => 'admin-client') }));
vi.mock('uuid', () => ({ v4: () => 'job-uuid' }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn(),
}));

const body = {
  leagueId: 1,
  draftName: '2026',
  rounds: 2,
  totalPicks: 4,
  draftOrder: JSON.stringify({ 10: 1, 11: 2 }),
  orderedTeams: JSON.stringify([{ team_id: 10 }, { team_id: 11 }]),
  status: 'pending',
};
const create = (b: object = body) => POST(request('/api/db/draft', { method: 'POST', body: b }));

beforeEach(() => {
  quietConsole();
  vi.mocked(importPlayers).mockResolvedValue(undefined);
});

describe('POST /api/db/draft', () => {
  it('400s when a field is missing', async () => {
    mockServerSupabase();
    expect((await create({ ...body, draftName: '' })).status).toBe(400);
  });

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await create()).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner(false);
    expect((await create()).status).toBe(403);
    expect(sb.client.rpc).not.toHaveBeenCalled();
  });

  it('creates the draft via create_draft_with_picks and schedules the player import', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respondRpc('create_draft_with_picks', { data: [{ created_draft_id: 42 }] });

    const res = await create();

    expect(await res.json()).toEqual({ draftId: 42, importJobId: 'job-uuid', message: 'Draft created successfully' });
    expect(sb.client.rpc).toHaveBeenCalledWith('create_draft_with_picks', {
      p_league_id: 1,
      p_name: '2026',
      p_rounds: 2,
      p_total_picks: 4,
      p_draft_order: { 10: 1, 11: 2 },
      p_status: 'pending',
      p_ordered_teams: [{ team_id: 10 }, { team_id: 11 }],
    });

    // The import runs after the response, as the service role.
    expect(importPlayers).not.toHaveBeenCalled();
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<void>)();
    expect(importPlayers).toHaveBeenCalledWith('admin-client', 'job-uuid');
    expect(getServerSupabaseAdminClient).toHaveBeenCalled();
  });

  it('logs rather than throws when the background import fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respondRpc('create_draft_with_picks', { data: [{ created_draft_id: 42 }] });
    vi.mocked(importPlayers).mockRejectedValue(new Error('sleeper down'));

    await create();
    await (vi.mocked(after).mock.calls[0][0] as () => Promise<void>)();

    expect(console.error).toHaveBeenCalledWith('Error during player import:', expect.any(Error));
  });

  it('500s when the RPC fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respondRpc('create_draft_with_picks', { error: new Error('rls') });

    const res = await create();
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ details: 'rls' });
  });

  it('500s when the RPC returns no draft id', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respondRpc('create_draft_with_picks', { data: [] });

    expect(await (await create()).json()).toMatchObject({ details: 'No draft ID returned' });
  });

  it('500s on malformed JSON fields', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    expect((await create({ ...body, draftOrder: '{not json' })).status).toBe(500);
  });

  it('aliases PUT to POST', () => {
    expect(PUT).toBe(POST);
  });
});

describe('GET /api/db/draft', () => {
  it('400s without a jobId', async () => {
    mockServerSupabase();
    expect((await GET(request('/api/db/draft'))).status).toBe(400);
  });

  it('returns the import job status', async () => {
    mockServerSupabase();
    vi.mocked(getJobStatus).mockResolvedValue({ status: 'complete', progress: 5, metadata: null });

    const res = await GET(request('/api/db/draft?jobId=j1'));

    expect(await res.json()).toEqual({ status: 'complete', progress: 5, metadata: null });
    expect(vi.mocked(getJobStatus).mock.calls[0][1]).toBe('j1');
  });

  it('500s when the lookup throws', async () => {
    mockServerSupabase();
    vi.mocked(getJobStatus).mockRejectedValue(new Error('boom'));
    expect((await GET(request('/api/db/draft?jobId=j1'))).status).toBe(500);
  });
});
