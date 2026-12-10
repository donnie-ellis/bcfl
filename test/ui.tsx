// UI test helpers. Files that use mockBrowserSupabase must also declare
//   vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
import React from 'react';
import { render } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { vi } from 'vitest';
import { createClient } from '@/lib/supabase/client';
import { createSupabaseMock } from './supabase';

/** Render with an isolated SWR cache so tests don't share fetched data. */
export function renderWithSWR(ui: React.ReactElement) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      {ui}
    </SWRConfig>,
  );
}

/** Point lib/supabase/client's createClient at a fresh fake client. */
export function mockBrowserSupabase(user: { id: string; email?: string } | null = { id: 'u-alice', email: 'alice@test.local' }) {
  const sb = createSupabaseMock({ user });
  vi.mocked(createClient).mockReturnValue(sb.client as never);
  return sb;
}

/** Toggle what window.matchMedia (and so useIsMobile) reports. */
export function setMobile(mobile: boolean) {
  (window as unknown as { __mobile?: boolean }).__mobile = mobile;
}
