import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getServerSupabaseAdminClient } from '@/lib/serverSupabaseClient';
import { createSupabaseMock } from '@/test/supabase';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { request } from '@/test/http';
import { POST } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/serverSupabaseClient', () => ({ getServerSupabaseAdminClient: vi.fn() }));

const invite = (body: object) => POST(request('/api/admin/invite', { method: 'POST', body }));

let admin: ReturnType<typeof createSupabaseMock>;
beforeEach(() => {
  quietConsole();
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://bcfl.test');
  admin = createSupabaseMock();
  vi.mocked(getServerSupabaseAdminClient).mockReturnValue(admin.client as never);
});

describe('POST /api/admin/invite', () => {
  it('400s without an email', async () => {
    expect((await invite({})).status).toBe(400);
  });

  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await invite({ email: 'a@b.c' })).status).toBe(401);
  });

  it('403s for non-commissioners', async () => {
    mockServerSupabase().asCommissioner(false);
    expect((await invite({ email: 'a@b.c' })).status).toBe(403);
    expect(admin.client.auth.admin.inviteUserByEmail).not.toHaveBeenCalled();
  });

  it('invites by email with a redirect to the confirm route', async () => {
    mockServerSupabase().asCommissioner();

    const res = await invite({ email: 'a@b.c' });

    expect(res.status).toBe(200);
    expect(admin.client.auth.admin.inviteUserByEmail).toHaveBeenCalledWith('a@b.c', {
      redirectTo: 'https://bcfl.test/auth/confirm?next=/dashboard',
    });
    expect(admin.queries('team_members')).toHaveLength(0);
  });

  it('links the invited user to a team when teamId is given', async () => {
    mockServerSupabase().asCommissioner();

    await invite({ email: 'a@b.c', teamId: 4 });

    expect(admin.queries('team_members')[0]).toContainEqual(['insert', [{ team_id: 4, user_id: 'invited-user' }]]);
  });

  it('500s when the invite fails', async () => {
    mockServerSupabase().asCommissioner();
    admin.client.auth.admin.inviteUserByEmail.mockResolvedValue({ data: { user: null }, error: new Error('rate limited') } as never);

    const res = await invite({ email: 'a@b.c' });

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ details: 'rate limited' });
  });

  it('500s when linking the team fails', async () => {
    mockServerSupabase().asCommissioner();
    admin.respond('team_members', { error: { message: 'duplicate owner' } });

    const res = await invite({ email: 'a@b.c', teamId: 4 });

    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ details: 'duplicate owner' });
  });
});
