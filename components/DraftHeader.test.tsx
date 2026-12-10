import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import DraftHeader from './DraftHeader';
import { draft, league, leagueSettings } from '@/test/fixtures';
import { mockFetch } from '@/test/http';
import { navigation } from '@/test/next';
import { mockBrowserSupabase, renderWithSWR } from '@/test/ui';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

const api = (overrides: Record<string, unknown> = {}) => mockFetch({
  '/api/db/league/1/isCommissioner': { isCommissioner: true },
  '/api/db/league/1/settings': leagueSettings,
  ...overrides,
});

const header = () => renderWithSWR(<DraftHeader league={league} draft={draft(1)} additionalContent={<span>extra</span>} />);

beforeEach(() => {
  mockBrowserSupabase(null);
  navigation.pathname = '/draft/7';
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('DraftHeader', () => {
  it('shows a skeleton title until league and draft load', () => {
    api();
    renderWithSWR(<DraftHeader league={undefined} draft={undefined} />);
    expect(screen.queryByText(/Draft$/)).not.toBeInTheDocument();
  });

  it('titles the draft and links to the draft views', async () => {
    api({ '/api/db/league/1/isCommissioner': { isCommissioner: false } });
    header();

    expect(screen.getByText("BCFL's 2026 Draft Draft")).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Draft Central' })[0]).toHaveAttribute('href', '/draft/7');
    expect(screen.getAllByRole('link', { name: 'Draft Board' })[0]).toHaveAttribute('href', '/draft/7/board');
    expect(screen.getByText('extra')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('link', { name: 'Kiosk Mode' })).not.toBeInTheDocument();
  });

  it("uses a bare apostrophe for league names ending in s", () => {
    api();
    renderWithSWR(<DraftHeader league={{ ...league, name: 'Titans' }} draft={draft(1)} />);
    expect(screen.getByText("Titans' 2026 Draft Draft")).toBeInTheDocument();
  });

  it('shows commissioner tools to the commissioner', async () => {
    api();
    header();
    expect((await screen.findAllByRole('link', { name: 'Kiosk Mode' }))[0]).toHaveAttribute('href', '/draft/7/kiosk');
    expect(screen.getByRole('button', { name: /Update ADP/ })).toBeInTheDocument();
  });

  it.each(['csv', 'pdf'])('downloads a %s export', async (type) => {
    const user = userEvent.setup();
    api({ [`/api/db/draft/7/export?type=${type}`]: 'file-bytes' });
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    header();

    await user.click(screen.getAllByRole('button', { name: /Export/ })[0]);
    await user.click(await screen.findByRole('menuitem', { name: `Export as ${type.toUpperCase()}` }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(`Draft exported as ${type.toUpperCase()} successfully`));
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('reports a failed export', async () => {
    const user = userEvent.setup();
    api({ '/api/db/draft/7/export?type=csv': { status: 500, body: {} } });
    header();

    await user.click(screen.getAllByRole('button', { name: /Export/ })[0]);
    await user.click(await screen.findByRole('menuitem', { name: 'Export as CSV' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to export draft as CSV. Please try again.'));
  });

  describe('Update ADP', () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const start = async (overrides: Record<string, unknown>, settings: unknown = leagueSettings) => {
      const fetchMock = api({ '/api/db/league/1/settings': settings, ...overrides });
      header();
      const button = await screen.findByRole('button', { name: /Update ADP/ });
      await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/settings'))).toBe(true));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(button);
      return fetchMock;
    };

    it('starts a PPR ADP job and polls until it completes', async () => {
      let polls = 0;
      const fetchMock = await start({
        'POST /api/db/draft/7/players/adp': { jobId: 'j1' },
        '/api/db/importJob/j1': () => (++polls < 2 ? { status: 'in_progress', progress: 50 } : { status: 'complete', progress: 100 }),
      });

      const body = JSON.parse(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/players/adp'))![1]!.body as string);
      expect(body).toEqual({ leagueId: 1, scoringType: 'ppr', numTeams: 3 });

      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(toast.loading).toHaveBeenCalledWith('Updating ADP... 50%', { id: 'toast-id' });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(toast.success).toHaveBeenCalledWith('ADP update completed successfully', { id: 'toast-id' });
    });

    it('uses standard scoring without a positive Rec category', async () => {
      const fetchMock = await start(
        { 'POST /api/db/draft/7/players/adp': { jobId: 'j1' }, '/api/db/importJob/j1': { status: 'complete' } },
        { ...leagueSettings, stat_categories: [{ name: 'Rec', value: 0 }] },
      );
      const body = JSON.parse(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/players/adp'))![1]!.body as string);
      expect(body.scoringType).toBe('standard');
    });

    it('reports a failed job', async () => {
      await start({ 'POST /api/db/draft/7/players/adp': { jobId: 'j1' }, '/api/db/importJob/j1': { status: 'error' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(toast.error).toHaveBeenCalledWith('ADP update encountered an error. Please try again.', { id: 'toast-id' });
    });

    it('reports a failed progress check', async () => {
      await start({ 'POST /api/db/draft/7/players/adp': { jobId: 'j1' }, '/api/db/importJob/j1': { status: 500, body: {} } });
      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      expect(toast.error).toHaveBeenCalledWith('ADP update encountered an error. Please try again.', { id: 'toast-id' });
    });

    it('explains a commissioner-only rejection', async () => {
      await start({ 'POST /api/db/draft/7/players/adp': { status: 403, body: { error: 'Unauthorized. Commissioner access required.' } } });
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('You must be a commissioner to update ADP.', { id: 'toast-id' }));
    });

    it('reports any other failure to start', async () => {
      await start({ 'POST /api/db/draft/7/players/adp': { status: 500, body: {} } });
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to start ADP update. Please try again.', { id: 'toast-id' }));
    });
  });
});
