import { describe, expect, it, vi } from 'vitest';
import { mockServerSupabase } from '@/test/route';
import { request } from '@/test/http';
import { GET } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));

const location = (res: Response) => res.headers.get('location');

describe('GET /auth/confirm', () => {
  it('exchanges a PKCE code for a session and redirects to next', async () => {
    const sb = mockServerSupabase(null);

    const res = await GET(request('/auth/confirm?code=abc&next=/draft/1'));

    expect(sb.client.auth.exchangeCodeForSession).toHaveBeenCalledWith('abc');
    expect(location(res)).toBe('http://localhost/draft/1');
  });

  it('defaults next to /dashboard', async () => {
    mockServerSupabase(null);
    expect(location(await GET(request('/auth/confirm?code=abc')))).toBe('http://localhost/dashboard');
  });

  it('sends a failed code exchange back to sign-in with the reason', async () => {
    const sb = mockServerSupabase(null);
    sb.client.auth.exchangeCodeForSession.mockResolvedValue({ error: { message: 'expired' } } as never);

    expect(location(await GET(request('/auth/confirm?code=abc')))).toBe('http://localhost/?error=expired');
  });

  it('verifies a token_hash link', async () => {
    const sb = mockServerSupabase(null);

    const res = await GET(request('/auth/confirm?token_hash=th&type=magiclink'));

    expect(sb.client.auth.verifyOtp).toHaveBeenCalledWith({ type: 'magiclink', token_hash: 'th' });
    expect(location(res)).toBe('http://localhost/dashboard');
  });

  it('sends a failed token_hash verification back to sign-in', async () => {
    const sb = mockServerSupabase(null);
    sb.client.auth.verifyOtp.mockResolvedValue({ error: { message: 'bad token' } } as never);

    expect(location(await GET(request('/auth/confirm?token_hash=th&type=email'))))
      .toBe('http://localhost/?error=bad+token');
  });

  it('passes an upstream GoTrue error through', async () => {
    mockServerSupabase(null);
    expect(location(await GET(request('/auth/confirm?error=access_denied&error_description=Link+expired'))))
      .toBe('http://localhost/?error=Link+expired');
  });

  // #42: `next` used to be appended to origin unvalidated, so `@evil.test`
  // turned the redirect into http://localhost@evil.test (an open redirect).
  it('only redirects to same-origin paths', async () => {
    mockServerSupabase(null);
    const target = new URL(location(await GET(request('/auth/confirm?code=abc&next=@evil.test')))!);
    expect(target.host).toBe('localhost');
  });

  it('still signs in and goes to /dashboard when next cannot be parsed', async () => {
    const sb = mockServerSupabase(null);

    const res = await GET(request('/auth/confirm?code=abc&next=//'));

    expect(sb.client.auth.exchangeCodeForSession).toHaveBeenCalledWith('abc');
    expect(location(res)).toBe('http://localhost/dashboard');
  });

  it('sends an off-site next to /dashboard after a token_hash sign-in', async () => {
    mockServerSupabase(null);
    expect(location(await GET(request('/auth/confirm?token_hash=th&type=magiclink&next=//evil.test'))))
      .toBe('http://localhost/dashboard');
  });

  it('falls back to a generic auth error with no params', async () => {
    mockServerSupabase(null);
    expect(location(await GET(request('/auth/confirm')))).toBe('http://localhost/?error=auth');
  });
});
