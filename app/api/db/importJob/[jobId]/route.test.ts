import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { GET } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const get = () => GET(request('/api/db/importJob/j1'), params({ jobId: 'j1' }));

beforeEach(quietConsole);

describe('GET /api/db/importJob/[jobId]', () => {
  it('returns status and progress, uncached', async () => {
    const sb = mockServerSupabase();
    sb.respond('import_jobs', { data: { status: 'in_progress', progress: 40 } });

    const res = await get();

    expect(await res.json()).toEqual({ status: 'in_progress', progress: 40 });
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
    expect(sb.queries('import_jobs')[0]).toContainEqual(['eq', ['id', 'j1']]);
  });

  it('500s uncached on a query error', async () => {
    mockServerSupabase().respond('import_jobs', { error: { message: 'boom' } });
    const res = await get();
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store, max-age=0');
  });
});
