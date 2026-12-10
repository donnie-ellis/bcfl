import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole, USER } from '@/test/route';
import { GET as getMe } from './route';
import { GET as getMyTeam } from './team/route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

beforeEach(quietConsole);

describe('GET /api/me', () => {
  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await getMe()).status).toBe(401);
  });

  it("returns the caller's profile", async () => {
    const sb = mockServerSupabase();
    sb.respond('profiles', { data: { id: USER.id, role: 'manager' } });

    const res = await getMe();

    expect(await res.json()).toEqual({ id: USER.id, role: 'manager' });
    expect(sb.queries('profiles')[0]).toContainEqual(['eq', ['id', USER.id]]);
  });

  it('500s when the profile query fails', async () => {
    mockServerSupabase().respond('profiles', { error: { message: 'boom' } });
    expect((await getMe()).status).toBe(500);
  });
});

describe('GET /api/me/team', () => {
  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await getMyTeam()).status).toBe(401);
  });

  it("returns the caller's team", async () => {
    const sb = mockServerSupabase();
    sb.respond('team_members', { data: { team: { id: 3, name: 'Alice FC' } } });

    expect(await (await getMyTeam()).json()).toEqual({ id: 3, name: 'Alice FC' });
    expect(sb.queries('team_members')[0]).toContainEqual(['eq', ['user_id', USER.id]]);
  });

  it('returns null when the caller has no team', async () => {
    mockServerSupabase();
    expect(await (await getMyTeam()).json()).toBeNull();
  });

  it('500s when the query fails', async () => {
    mockServerSupabase().respond('team_members', { error: { message: 'boom' } });
    expect((await getMyTeam()).status).toBe(500);
  });
});
