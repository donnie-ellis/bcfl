import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import DraftBoardPage from './page';
import { draftApi, pickRow, postBodies, quiet, realtimePick } from '../test-helpers';
import { draft } from '@/test/fixtures';
import { navigation } from '@/test/next';
import { mockBrowserSupabase, renderWithSWR, setMobile } from '@/test/ui';
import type { SupabaseMock } from '@/test/supabase';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

let sb: SupabaseMock;
beforeEach(() => {
  quiet();
  navigation.params = { draftId: '7' };
  sb = mockBrowserSupabase(null);
});

const ready = () => screen.findByText('Round 2', { selector: 'h3' });
const square = (overall: number) => screen.getByText(`Overall: ${overall}`).closest('button')!;

describe('Draft Board', () => {
  it('shows every round and selects the current one', async () => {
    draftApi({ made: 3 });
    renderWithSWR(<DraftBoardPage />);
    expect(document.querySelector('.animate-spin')).toBeInTheDocument();

    await ready();
    expect(screen.getByText('Round 1', { selector: 'h3' })).toBeInTheDocument();
    expect(screen.getAllByText(/^Overall:/)).toHaveLength(6);
    expect(screen.getByRole('combobox')).toHaveTextContent('Round 2');
  });

  it('scrolls to the current round on load (#45)', async () => {
    draftApi({ made: 3 });
    renderWithSWR(<DraftBoardPage />);
    await ready();
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled(), { timeout: 300 });
  });

  it('jumps to a round from the selector', async () => {
    const user = userEvent.setup();
    draftApi();
    renderWithSWR(<DraftBoardPage />);
    await ready();
    vi.mocked(Element.prototype.scrollIntoView).mockClear();

    await user.click(screen.getByRole('combobox'));
    await user.click(await screen.findByRole('option', { name: 'Round 2' }));

    expect(screen.getByRole('combobox')).toHaveTextContent('Round 2');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });
  });

  it('shows one round at a time on mobile', async () => {
    setMobile(true);
    draftApi({ made: 4 });
    renderWithSWR(<DraftBoardPage />);
    expect(await screen.findByText('Round 2', { selector: 'h3' })).toBeInTheDocument();
    expect(screen.queryByText('Round 1', { selector: 'h3' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/^Overall:/)).toHaveLength(3);
  });

  it('shows the final board once the draft is complete', async () => {
    draftApi({ made: 6, overrides: { '/api/db/draft/7': { ...draft(6), status: 'completed', current_pick: 7 } } });
    renderWithSWR(<DraftBoardPage />);
    expect(await screen.findByText('Draft Completed')).toBeInTheDocument();
    expect(screen.getAllByText(/^Overall:/)).toHaveLength(6);
  });

  it('has no commissioner actions for managers', async () => {
    draftApi({ overrides: { '/api/db/league/1/isCommissioner': { isCommissioner: false } } });
    renderWithSWR(<DraftBoardPage />);
    await ready();
    expect(screen.getByText('Overall: 1').closest('button')).toBeNull();
  });

  describe('commissioner actions', () => {
    it('toggles keeper status on a made pick', async () => {
      const user = userEvent.setup();
      const { fetchMock } = draftApi();
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(1));
      await user.click(await screen.findByRole('switch'));

      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Keeper status set successfully'));
      expect(postBodies(fetchMock, 'PUT', '/api/db/draft/7/pick/setKeeper')).toEqual([{ pickId: 101, isKeeper: true }]);
    });

    it('reports a failed keeper change', async () => {
      const user = userEvent.setup();
      draftApi({ overrides: { 'PUT /api/db/draft/7/pick/setKeeper': { status: 500, body: {} } } });
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(1));
      await user.click(await screen.findByRole('switch'));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to update keeper status. Please try again.'));
    });

    it('deletes a made pick', async () => {
      const user = userEvent.setup();
      const { fetchMock } = draftApi();
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(1));
      await user.click(await screen.findByRole('button', { name: 'Delete Pick' }));

      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Pick deleted successfully'));
      expect(postBodies(fetchMock, 'DELETE', '/api/db/draft/7/pick')).toEqual([{ pickId: 101 }]);
    });

    it('reports a failed delete', async () => {
      const user = userEvent.setup();
      draftApi({ overrides: { 'DELETE /api/db/draft/7/pick': { status: 500, body: {} } } });
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(1));
      await user.click(await screen.findByRole('button', { name: 'Delete Pick' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to delete pick. Please try again.'));
    });

    it('sets an open pick from the player sheet', async () => {
      const user = userEvent.setup();
      const { fetchMock } = draftApi();
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(5));
      await user.click(await screen.findByRole('button', { name: 'Set Pick' }));
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText('Set Pick for Bob United')).toBeInTheDocument();

      await user.click(await within(sheet).findByText('CeeDee Lamb', { selector: 'p.font-semibold' }));
      await user.click(within(sheet).getByRole('button', { name: 'Draft CeeDee Lamb' }));

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(postBodies(fetchMock, 'POST', '/api/db/draft/7/pick')).toEqual([{ pickId: 105, playerId: 6 }]);
    });

    it('reports a failed set pick', async () => {
      const user = userEvent.setup();
      draftApi({ overrides: { 'POST /api/db/draft/7/pick': { status: 500, body: {} } } });
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(5));
      await user.click(await screen.findByRole('button', { name: 'Set Pick' }));
      const sheet = await screen.findByRole('dialog');
      await user.click(await within(sheet).findByText('CeeDee Lamb', { selector: 'p.font-semibold' }));
      await user.click(within(sheet).getByRole('button', { name: 'Draft CeeDee Lamb' }));

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to set pick. Please try again.'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    it('tells the commissioner when the player was already drafted (#27)', async () => {
      const user = userEvent.setup();
      draftApi({ overrides: { 'POST /api/db/draft/7/pick': { status: 409, body: { error: 'That player has already been drafted.' } } } });
      renderWithSWR(<DraftBoardPage />);
      await ready();

      await user.click(square(5));
      await user.click(await screen.findByRole('button', { name: 'Set Pick' }));
      const sheet = await screen.findByRole('dialog');
      await user.click(await within(sheet).findByText('CeeDee Lamb', { selector: 'p.font-semibold' }));
      await user.click(within(sheet).getByRole('button', { name: 'Draft CeeDee Lamb' }));

      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('That player has already been drafted.'));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });

  it('announces realtime picks and catches up after the tab was hidden', async () => {
    const { server } = draftApi();
    renderWithSWR(<DraftBoardPage />);
    await ready();

    await realtimePick(sb, { ...pickRow(1), is_keeper: true });
    await realtimePick(sb, pickRow(2));
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Bob United drafted Bijan Robinson', {
      description: 'ATL - RB',
      duration: 5000,
    });

    server.made = 2;

    server.made = 3;
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Carol Crushers drafted Justin Jefferson', expect.anything()));

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    act(() => { window.dispatchEvent(new Event('focus')); });
  });

  it('clears a pick deleted on another screen (#31)', async () => {
    draftApi({ made: 2 });
    renderWithSWR(<DraftBoardPage />);
    await ready();
    expect(screen.getByText('Bijan Robinson')).toBeInTheDocument();

    await realtimePick(sb, { ...pickRow(2), player_id: null, is_picked: false });
    await waitFor(() => expect(screen.queryByText('Bijan Robinson')).not.toBeInTheDocument());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('logs a failed refresh and unsubscribes on unmount', async () => {
    const { fetchMock } = draftApi();
    const { unmount } = renderWithSWR(<DraftBoardPage />);
    await ready();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(console.error).toHaveBeenCalledWith('Error refreshing picks:', expect.any(Error)));

    unmount();
    expect(sb.client.removeChannel).toHaveBeenCalled();
  });
});
