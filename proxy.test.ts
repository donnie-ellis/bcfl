import { describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import { config, proxy } from './proxy';

vi.mock('@/lib/supabase/middleware', () => ({ updateSession: vi.fn() }));

const session = (user: { id: string } | null) => {
  const response = NextResponse.next();
  vi.mocked(updateSession).mockResolvedValue({ response, user } as never);
  return response;
};

describe('proxy', () => {
  it('lets signed-in users through with the refreshed session response', async () => {
    const response = session({ id: 'u1' });
    expect(await proxy(new NextRequest('http://localhost/dashboard'))).toBe(response);
  });

  it.each(['/', '/auth/confirm'])('lets signed-out users reach the public path %s', async (path) => {
    const response = session(null);
    expect(await proxy(new NextRequest(`http://localhost${path}`))).toBe(response);
  });

  it('redirects signed-out users to the sign-in page', async () => {
    session(null);
    const result = await proxy(new NextRequest('http://localhost/draft/1'));
    expect(result.status).toBe(307);
    expect(result.headers.get('location')).toBe('http://localhost/');
  });

  it('skips API routes and static assets', () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test('/dashboard')).toBe(true);
    expect(matcher.test('/api/me')).toBe(false);
    expect(matcher.test('/_next/static/chunk.js')).toBe(false);
    expect(matcher.test('/favicon.ico')).toBe(false);
  });
});
