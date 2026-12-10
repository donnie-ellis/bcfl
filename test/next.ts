// Shared next/navigation mock (wired up in test/setup-ui.ts).
import { vi } from 'vitest';

export const navigation = {
  router: { push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() },
  params: {} as Record<string, string>,
  pathname: '/',
};

export const navigationMock = {
  useRouter: () => navigation.router,
  useParams: () => navigation.params,
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
};
