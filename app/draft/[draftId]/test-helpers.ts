// Shared API fixture for the three draft views (central, board, kiosk).
import { vi } from 'vitest';
import { act } from '@testing-library/react';
import type { Pick } from '@/lib/types';
import { draft, league, leagueSettings, picks, players, teams } from '@/test/fixtures';
import { mockFetch } from '@/test/http';
import type { SupabaseMock } from '@/test/supabase';

/** Mutable server state: `made` picks are filled; POST /pick fills the next one. */
export function draftApi(opts: { made?: number; myTeam?: unknown; overrides?: Record<string, unknown> } = {}) {
  const server = { made: opts.made ?? 1, draftOverrides: {} as Record<string, unknown> };
  const fetchMock = mockFetch({
    '/api/me': { role: 'commissioner' },
    '/api/me/team': opts.myTeam === undefined ? teams[1] : opts.myTeam,
    '/api/db/draft/7': () => ({ ...draft(server.made), ...server.draftOverrides }),
    '/api/db/draft/7/picks': () => picks(server.made),
    '/api/db/draft/7/players': players,
    '/api/db/league/1': league,
    '/api/db/league/1/settings': leagueSettings,
    '/api/db/league/1/teams': teams,
    '/api/db/league/1/players': players,
    '/api/db/league/undefined/players': [],
    '/api/db/league/1/isCommissioner': { isCommissioner: true },
    'POST /api/db/draft/7/pick': () => {
      server.made += 1;
      return { message: 'Pick submitted successfully' };
    },
    'DELETE /api/db/draft/7/pick': { message: 'ok' },
    'PUT /api/db/draft/7/pick/setKeeper': { message: 'ok' },
    ...opts.overrides,
  });
  return { server, fetchMock };
}

export const postBodies = (fetchMock: ReturnType<typeof mockFetch>, method: string, path: string) =>
  fetchMock.mock.calls
    .filter(([u, i]) => String(u) === path && i?.method === method)
    .map(([, i]) => JSON.parse(i!.body as string));

/** Fire the picks realtime handler the page registered on its channel. */
export async function realtimePick(sb: SupabaseMock, pick: Partial<Pick>) {
  const handler = sb.channel.on.mock.calls.at(-1)![2] as (payload: { new: Partial<Pick> }) => unknown;
  await act(async () => {
    await handler({ new: pick });
  });
}

/** Fire the channel's subscribe() status callback. */
export function subscriptionStatus(sb: SupabaseMock, status: string) {
  const callback = sb.channel.subscribe.mock.calls.at(-1)?.[0] as ((s: string) => void) | undefined;
  callback?.(status);
}

export const quiet = () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
};
