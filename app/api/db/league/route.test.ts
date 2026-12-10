import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { GET as getLeague } from './route';
import { GET as getById, POST as updateLeague, PUT as putLeague } from './[leagueId]/route';
import { GET as getDrafts } from './[leagueId]/drafts/route';
import { GET as getIsCommissioner } from './[leagueId]/isCommissioner/route';
import { GET as getSettings, POST as saveSettings, PUT as putSettings } from './[leagueId]/settings/route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const ctx = params({ leagueId: '1' });

beforeEach(quietConsole);

describe('GET /api/db/league', () => {
  it('returns the single league', async () => {
    const sb = mockServerSupabase();
    sb.respond('leagues', { data: { id: 1, name: 'BCFL' } });

    expect(await (await getLeague()).json()).toEqual({ id: 1, name: 'BCFL' });
    expect(sb.queries('leagues')[0]).toContainEqual(['limit', [1]]);
  });

  it('500s on a query error', async () => {
    mockServerSupabase().respond('leagues', { error: { message: 'boom' } });
    expect((await getLeague()).status).toBe(500);
  });
});

describe('/api/db/league/[leagueId]', () => {
  const post = (b: object) => updateLeague(request('/api/db/league/1', { method: 'POST', body: b }), ctx);

  it('GET returns the league by id', async () => {
    const sb = mockServerSupabase();
    sb.respond('leagues', { data: { id: 1 } });
    expect(await (await getById(request('/api/db/league/1'), ctx)).json()).toEqual({ id: 1 });
    expect(sb.queries('leagues')[0]).toContainEqual(['eq', ['id', 1]]);
  });

  it('GET 500s on a query error', async () => {
    mockServerSupabase().respond('leagues', { error: { message: 'boom' } });
    expect((await getById(request('/api/db/league/1'), ctx)).status).toBe(500);
  });

  it('POST 401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await post({ name: 'x' })).status).toBe(401);
  });

  it('POST 403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await post({ name: 'x' })).status).toBe(403);
  });

  it('POST updates and returns the league', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('leagues', { data: { id: 1, name: 'Renamed' } });

    expect(await (await post({ name: 'Renamed' })).json()).toEqual({ id: 1, name: 'Renamed' });
    expect(sb.queries('leagues')[0]).toContainEqual(['update', [{ name: 'Renamed' }]]);
  });

  it('POST 500s when the update fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('leagues', { error: { message: 'boom' } });
    expect((await post({ name: 'x' })).status).toBe(500);
  });

  it('aliases PUT to POST', () => {
    expect(putLeague).toBe(updateLeague);
  });
});

describe('GET /api/db/league/[leagueId]/drafts', () => {
  it("returns the league's drafts, uncached", async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: [{ id: 7 }] });

    const res = await getDrafts(request('/api/db/league/1/drafts'), ctx);

    expect(await res.json()).toEqual([{ id: 7 }]);
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(sb.queries('drafts')[0]).toContainEqual(['eq', ['league_id', 1]]);
  });

  it('500s uncached on a query error', async () => {
    mockServerSupabase().respond('drafts', { error: { message: 'boom' } });
    const res = await getDrafts(request('/api/db/league/1/drafts'), ctx);
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
  });
});

describe('GET /api/db/league/[leagueId]/isCommissioner', () => {
  const get = () => getIsCommissioner(request('/api/db/league/1/isCommissioner'), ctx);

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    const res = await get();
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ isCommissioner: false });
  });

  it.each([true, false])('reports isCommissioner=%s', async (value) => {
    mockServerSupabase().asCommissioner(value);
    expect(await (await get()).json()).toEqual({ isCommissioner: value });
  });

  it('500s when the lookup throws', async () => {
    const sb = mockServerSupabase();
    sb.client.from = vi.fn(() => {
      throw new Error('network');
    });
    expect((await get()).status).toBe(500);
  });
});

describe('/api/db/league/[leagueId]/settings', () => {
  const post = (b: object) => saveSettings(request('/api/db/league/1/settings', { method: 'POST', body: b }), ctx);

  it('GET returns the settings row', async () => {
    const sb = mockServerSupabase();
    sb.respond('league_settings', { data: { league_id: 1, draft_type: 'snake' } });
    expect(await (await getSettings(request('/api/db/league/1/settings'), ctx)).json()).toEqual({ league_id: 1, draft_type: 'snake' });
    expect(sb.queries('league_settings')[0]).toContainEqual(['eq', ['league_id', 1]]);
  });

  it('GET 500s on a query error', async () => {
    mockServerSupabase().respond('league_settings', { error: { message: 'boom' } });
    expect((await getSettings(request('/api/db/league/1/settings'), ctx)).status).toBe(500);
  });

  it('POST 401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await post({})).status).toBe(401);
  });

  it('POST 403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await post({})).status).toBe(403);
  });

  it('POST upserts on league_id, forcing the URL league', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();

    expect((await post({ draft_type: 'snake', league_id: 999 })).status).toBe(200);
    expect(sb.queries('league_settings')[0]).toContainEqual(
      ['upsert', [{ draft_type: 'snake', league_id: 1 }, { onConflict: 'league_id' }]],
    );
  });

  it('POST 500s when the upsert fails', async () => {
    const sb = mockServerSupabase();
    sb.asCommissioner();
    sb.respond('league_settings', { error: { message: 'boom' } });
    expect((await post({})).status).toBe(500);
  });

  it('aliases PUT to POST', () => {
    expect(putSettings).toBe(saveSettings);
  });
});
