import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import DraftPage from './page';
import { draftApi, pickRow, postBodies, quiet, realtimeDraft, realtimePick, subscriptionStatus } from './test-helpers';
import { draft } from '@/test/fixtures';
import { navigation } from '@/test/next';
import { mockBrowserSupabase, renderWithSWR } from '@/test/ui';
import type { SupabaseMock } from '@/test/supabase';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));

let sb: SupabaseMock;
beforeEach(() => {
  quiet();
  navigation.params = { draftId: '7' };
  sb = mockBrowserSupabase(null);
});

// The desktop and mobile layouts are both in the DOM (CSS hides one); the
// desktop columns come first.
const desktopPlayer = (name: string) => screen.getAllByText(name, { selector: 'p.font-semibold' })[0];
const ready = () => screen.findByText('Select a Player');

describe('Draft Central', () => {
  it('shows a spinner, then the draft room for the signed-in manager', async () => {
    draftApi();
    renderWithSWR(<DraftPage />);
    expect(document.querySelector('.animate-spin')).toBeInTheDocument();

    await ready();
    expect(screen.getAllByText('Round 1 Pick 2').length).toBeGreaterThan(0);
    expect(screen.getAllByText("Bob United's team").length).toBeGreaterThan(0);
    expect(sb.client.channel).toHaveBeenCalledWith('draft_7');
    expect(sb.channel.on).toHaveBeenCalledWith('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'picks', filter: 'draft_id=eq.7' }, expect.any(Function));
    expect(sb.channel.on).toHaveBeenCalledWith('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'drafts', filter: 'id=eq.7' }, expect.any(Function));
  });

  it('tells users without a team to ask the commissioner', async () => {
    draftApi({ myTeam: null });
    renderWithSWR(<DraftPage />);
    expect(await screen.findByText("You don't have a team in this league.")).toBeInTheDocument();
  });

  it('selects and deselects a player, then drafts on your turn', async () => {
    const user = userEvent.setup();
    const { fetchMock } = draftApi();
    renderWithSWR(<DraftPage />);
    await ready();

    await user.click(desktopPlayer('Bijan Robinson'));
    expect(screen.getByText('Do you want to draft Bijan Robinson?')).toBeInTheDocument();
    await user.click(desktopPlayer('Bijan Robinson'));
    expect(screen.getByText('Select a Player')).toBeInTheDocument();

    await user.click(desktopPlayer('Bijan Robinson'));
    await user.click(screen.getAllByRole('button', { name: 'Draft Bijan Robinson' })[0]);

    await waitFor(() => expect(screen.getByText('Select a Player')).toBeInTheDocument());
    expect(postBodies(fetchMock, 'POST', '/api/db/draft/7/pick')).toEqual([{ pickId: 102, playerId: 2 }]);
    await waitFor(() => expect(screen.getAllByText('Round 1 Pick 3').length).toBeGreaterThan(0));
  });

  it('reports a failed pick', async () => {
    const user = userEvent.setup();
    draftApi({ overrides: { 'POST /api/db/draft/7/pick': { status: 500, body: {} } } });
    renderWithSWR(<DraftPage />);
    await ready();

    await user.click(desktopPlayer('Bijan Robinson'));
    await user.click(screen.getAllByRole('button', { name: 'Draft Bijan Robinson' })[0]);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to submit pick. Please try again.'));
    expect(screen.getAllByRole('button', { name: 'Draft Bijan Robinson' })[0]).toBeEnabled();
  });

  it('tells the user when the player was already drafted (#27)', async () => {
    const user = userEvent.setup();
    draftApi({ overrides: { 'POST /api/db/draft/7/pick': { status: 409, body: { error: 'That player has already been drafted.' } } } });
    renderWithSWR(<DraftPage />);
    await ready();

    await user.click(desktopPlayer('Bijan Robinson'));
    await user.click(screen.getAllByRole('button', { name: 'Draft Bijan Robinson' })[0]);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('That player has already been drafted.'));
    expect(screen.getAllByRole('button', { name: 'Draft Bijan Robinson' })[0]).toBeEnabled();
  });

  it('applies realtime picks from the payload and announces only new ones (#31)', async () => {
    const { fetchMock } = draftApi();
    renderWithSWR(<DraftPage />);
    await ready();
    const before = fetchMock.mock.calls.length;

    await realtimePick(sb, { ...pickRow(1), is_keeper: true });
    expect(toast.success).not.toHaveBeenCalled();

    await realtimePick(sb, pickRow(2));
    expect(toast.success).toHaveBeenCalledWith('Bob United has made pick #2', {
      description: 'Bijan Robinson (ATL) - RB',
      duration: 5000,
    });
    await waitFor(() => expect(screen.getAllByText('Round 1 Pick 3').length).toBeGreaterThan(0));
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it('reopens a pick deleted on another screen (#31)', async () => {
    draftApi({ made: 2 });
    renderWithSWR(<DraftPage />);
    await ready();
    expect(screen.getAllByText('Round 1 Pick 3').length).toBeGreaterThan(0);

    await realtimePick(sb, { ...pickRow(2), player_id: null, is_picked: false });
    await waitFor(() => expect(screen.getAllByText('Round 1 Pick 2').length).toBeGreaterThan(0));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('ignores a draft update before the draft has loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    renderWithSWR(<DraftPage />);
    await realtimeDraft(sb, { status: 'completed' });
    expect(document.querySelector('.animate-spin')).toBeInTheDocument();
  });

  it('catches up on picks missed while the tab was hidden', async () => {
    const { server } = draftApi();
    renderWithSWR(<DraftPage />);
    await ready();

    server.made = 3;
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));

    act(() => { window.dispatchEvent(new Event('focus')); });
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(screen.getAllByText('Round 2 Pick 1').length).toBeGreaterThan(0));
    expect(toast.success).toHaveBeenCalledTimes(2);
  });

  it('logs a failed refresh', async () => {
    draftApi({ overrides: { '/api/db/draft/7/picks': () => { throw new Error('offline'); } } });
    renderWithSWR(<DraftPage />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(console.error).toHaveBeenCalledWith('Error refreshing picks:', expect.any(Error)));
  });

  it('logs subscription status and unsubscribes on unmount', async () => {
    draftApi();
    const { unmount } = renderWithSWR(<DraftPage />);
    await ready();

    subscriptionStatus(sb, 'SUBSCRIBED');
    subscriptionStatus(sb, 'CHANNEL_ERROR');
    expect(console.error).toHaveBeenCalledWith('Error subscribing to draft updates:', 'CHANNEL_ERROR');

    unmount();
    expect(sb.client.removeChannel).toHaveBeenCalled();
  });

  it('queues players, drops drafted ones from the queue, and selects from it', async () => {
    const user = userEvent.setup();
    draftApi();
    renderWithSWR(<DraftPage />);
    await ready();

    const addButton = (name: string) => within(desktopPlayer(name).closest('.rounded-lg')!).getByRole('button');
    await user.click(addButton('Bijan Robinson'));
    await user.click(addButton('Bijan Robinson'));
    await user.click(addButton('CeeDee Lamb'));
    expect(toast.success).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenCalledWith('Bijan Robinson has been added to your queue.');
    expect(screen.getAllByText('(2)').length).toBeGreaterThan(0);

    await screen.findAllByTitle('Move down in queue');
    await user.click(screen.getAllByTitle('Move down in queue')[0]);

    await realtimePick(sb, pickRow(2));
    await waitFor(() => expect(screen.getAllByText('(1)').length).toBeGreaterThan(0));

    await user.click(screen.getAllByRole('button', { name: /Clear Queue/ })[0]);
    expect(screen.getAllByText('(0)').length).toBeGreaterThan(0);
  });

  it('corrects a stale current_pick from the picks it loads', async () => {
    draftApi({ overrides: { '/api/db/draft/7': { ...draft(1), current_pick: 1 } } });
    renderWithSWR(<DraftPage />);
    await ready();
    expect(screen.getAllByText('Round 1 Pick 2').length).toBeGreaterThan(0);
  });

  describe('mobile layout', () => {
    it('switches tabs and drafts from the bottom sheet', async () => {
      const user = userEvent.setup();
      const { fetchMock } = draftApi();
      renderWithSWR(<DraftPage />);
      await ready();

      // Open the sheet with nothing selected: it sends you to the players tab.
      await user.click(screen.getAllByRole('button').find(b => b.querySelector('.lucide-plus'))!);
      const sheet = await screen.findByRole('dialog');
      expect(within(sheet).getByText('No player selected')).toBeInTheDocument();
      await user.click(within(sheet).getByRole('button', { name: 'Click to choose a player' }));
      await waitFor(() => expect(screen.getByRole('tab', { name: 'Players' })).toHaveAttribute('data-state', 'active'));

      // Picking from the mobile list opens the sheet with that player.
      const panel = screen.getByRole('tabpanel');
      await user.click(within(panel).getByText('CeeDee Lamb', { selector: 'p.font-semibold' }));
      const pickSheet = await screen.findByRole('dialog');
      await user.click(within(pickSheet).getByRole('button', { name: 'Draft CeeDee Lamb' }));
      await waitFor(() => expect(postBodies(fetchMock, 'POST', '/api/db/draft/7/pick')).toEqual([{ pickId: 102, playerId: 6 }]));

      await user.keyboard('{Escape}');
      await user.click(screen.getByRole('tab', { name: 'My Team' }));
      expect(within(screen.getByRole('tabpanel')).getAllByText("Bob United's team").length).toBeGreaterThan(0);
    });

    it('selects a queued player from the sheet', async () => {
      const user = userEvent.setup();
      draftApi();
      renderWithSWR(<DraftPage />);
      await ready();

      await user.click(within(desktopPlayer('Breece Hall').closest('.rounded-lg')!).getByRole('button'));
      await user.click(screen.getAllByRole('button').find(b => b.querySelector('.lucide-plus'))!);
      const sheet = await screen.findByRole('dialog');
      await user.click(await within(sheet).findByText('Breece Hall'));
      expect(within(sheet).getByRole('button', { name: 'Draft Breece Hall' })).toBeInTheDocument();
    });
  });
});
