// Route-handler test helper. Test files must also declare
//   vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
// (vi.mock is hoisted per file, so it can't live here).
import { vi } from 'vitest';
import { createClient } from '@/lib/supabase/server';
import { createSupabaseMock } from './supabase';

export const USER = { id: 'user-1', email: 'user@test.local' };

/** Point lib/supabase/server's createClient at a fresh fake client for `user` (null = signed out). */
export function mockServerSupabase(user: { id: string; email?: string } | null = USER) {
  const sb = createSupabaseMock({ user });
  vi.mocked(createClient).mockResolvedValue(sb.client as never);
  return sb;
}

/** Silence the console.error calls route handlers make on their error paths. */
export function quietConsole() {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
}
