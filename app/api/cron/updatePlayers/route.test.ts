import { beforeEach, describe, expect, it, vi } from 'vitest';
import { importPlayers } from '@/lib/playersImport';
import { getServerSupabaseAdminClient } from '@/lib/serverSupabaseClient';
import { quietConsole } from '@/test/route';
import { request } from '@/test/http';
import { GET } from './route';

vi.mock('@/lib/playersImport', () => ({ importPlayers: vi.fn() }));
vi.mock('@/lib/serverSupabaseClient', () => ({ getServerSupabaseAdminClient: vi.fn(() => 'admin-client') }));

const cron = (auth?: string) =>
  GET(request('/api/cron/updatePlayers', { headers: auth ? { authorization: auth } : {} }));

beforeEach(() => {
  quietConsole();
  vi.stubEnv('CRON_SECRET', 's3cret');
});

describe('GET /api/cron/updatePlayers', () => {
  it('401s without the cron secret', async () => {
    expect((await cron()).status).toBe(401);
    expect((await cron('Bearer wrong')).status).toBe(401);
    expect(importPlayers).not.toHaveBeenCalled();
  });

  it('runs the import with the service-role client', async () => {
    const res = await cron('Bearer s3cret');
    expect(res.status).toBe(200);
    expect(getServerSupabaseAdminClient).toHaveBeenCalled();
    expect(importPlayers).toHaveBeenCalledWith('admin-client');
  });

  it('500s when the import fails', async () => {
    vi.mocked(importPlayers).mockRejectedValue(new Error('sleeper down'));
    expect((await cron('Bearer s3cret')).status).toBe(500);
  });
});
