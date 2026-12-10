import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createBrowserClient, createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseJsClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

vi.mock('@supabase/ssr', () => ({ createBrowserClient: vi.fn(), createServerClient: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn(() => ({ admin: true })) }));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));

type CookieMethods = {
  getAll: () => unknown;
  setAll: (cookies: { name: string; value: string; options?: object }[]) => void;
};
const cookieMethods = () => (vi.mocked(createServerClient).mock.calls[0][2] as { cookies: CookieMethods }).cookies;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-key');
});

describe('lib/supabase/client', () => {
  it('creates a browser client with the public URL and anon key', async () => {
    const { createClient } = await import('./client');
    createClient();
    expect(createBrowserClient).toHaveBeenCalledWith('http://sb.test', 'anon-key');
  });
});

describe('lib/supabase/server', () => {
  it('creates a server client that reads and writes the request cookie store', async () => {
    const store = { getAll: vi.fn(() => [{ name: 'a', value: '1' }]), set: vi.fn() };
    vi.mocked(cookies).mockResolvedValue(store as never);
    const { createClient } = await import('./server');

    await createClient();

    expect(vi.mocked(createServerClient).mock.calls[0].slice(0, 2)).toEqual(['http://sb.test', 'anon-key']);
    const { getAll, setAll } = cookieMethods();
    expect(getAll()).toEqual([{ name: 'a', value: '1' }]);
    setAll([{ name: 'b', value: '2', options: { path: '/' } }]);
    expect(store.set).toHaveBeenCalledWith('b', '2', { path: '/' });
  });

  it('ignores cookie writes from Server Components, which cannot set cookies', async () => {
    const store = { getAll: vi.fn(() => []), set: vi.fn(() => { throw new Error('read-only'); }) };
    vi.mocked(cookies).mockResolvedValue(store as never);
    const { createClient } = await import('./server');

    await createClient();

    expect(() => cookieMethods().setAll([{ name: 'b', value: '2' }])).not.toThrow();
  });
});

describe('lib/supabase/middleware updateSession', () => {
  it('returns the signed-in user and copies refreshed cookies onto the response', async () => {
    const user = { id: 'u1' };
    vi.mocked(createServerClient).mockReturnValue({ auth: { getUser: async () => ({ data: { user } }) } } as never);
    const { updateSession } = await import('./middleware');
    const req = new NextRequest('http://localhost/dashboard', { headers: { cookie: 'sb=old' } });

    const pending = updateSession(req);
    const { getAll, setAll } = cookieMethods();
    expect(getAll()).toEqual([{ name: 'sb', value: 'old' }]);
    setAll([{ name: 'sb', value: 'new', options: { path: '/' } }]);
    const { response, user: result } = await pending;

    expect(result).toBe(user);
    expect(req.cookies.get('sb')?.value).toBe('new');
    expect(response.cookies.get('sb')?.value).toBe('new');
  });
});

describe('lib/serverSupabaseClient', () => {
  it('creates the service-role client once and reuses it', async () => {
    const { getServerSupabaseAdminClient } = await import('../serverSupabaseClient');

    const first = getServerSupabaseAdminClient();
    const second = getServerSupabaseAdminClient();

    expect(first).toBe(second);
    expect(createSupabaseJsClient).toHaveBeenCalledTimes(1);
    expect(createSupabaseJsClient).toHaveBeenCalledWith('http://sb.test', 'service-key');
  });
});
