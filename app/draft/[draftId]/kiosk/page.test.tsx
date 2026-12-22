import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import KioskPage from './page';
import { draftApi, pickRow, postBodies, quiet, realtimeDraft, realtimePick, subscriptionStatus } from '../test-helpers';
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

const ready = () => screen.findByText("Bob United's draft summary");
const listPlayer = (name: string) => screen.getAllByText(name, { selector: 'p.font-semibold' }).at(-1)!;

describe('Kiosk', () => {
  it('shows the team on the clock with its needs and the current round', async () => {
    draftApi();
    renderWithSWR(<KioskPage />);

    await ready();
    expect(screen.getByText('Round 1')).toBeInTheDocument();
    expect(screen.getByText('Pick 2 of 6')).toBeInTheDocument();
    expect(screen.getByText('Remaining Picks')).toBeInTheDocument();
    expect(screen.getByText('Select a player to proceed')).toBeInTheDocument();
    expect(screen.getByText('bob@test.local')).toBeInTheDocument();
    expect(screen.queryByRole('status', { name: 'Loading draft' })).not.toBeInTheDocument();
  });

  it('shows a spinner instead of the layout until the draft loads (#48)', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
    renderWithSWR(<KioskPage />);

    expect(screen.getByRole('status', { name: 'Loading draft' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Round/ })).not.toBeInTheDocument();
  });

  it('sends non-commissioners to the dashboard', async () => {
    draftApi({ overrides: { '/api/me': { role: 'manager' } } });
    renderWithSWR(<KioskPage />);
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith('/dashboard'));
  });

  it('confirms and submits a pick, or backs out', async () => {
    const user = userEvent.setup();
    const { fetchMock } = draftApi();
    renderWithSWR(<KioskPage />);
    await ready();

    await user.click(listPlayer('Bijan Robinson'));
    expect(screen.getByText('Ready to draft Bijan Robinson?')).toBeInTheDocument();
    // Clicking the confirmation card again deselects.
    await user.click(screen.getByText('Bijan Robinson', { selector: 'h3' }));
    expect(screen.queryByText('Ready to draft Bijan Robinson?')).not.toBeInTheDocument();

    await user.click(listPlayer('Breece Hall'));
    await user.click(screen.getByRole('button', { name: 'Draft Breece Hall' }));

    await waitFor(() => expect(postBodies(fetchMock, 'POST', '/api/db/draft/7/pick')).toEqual([{ pickId: 102, playerId: 5 }]));
    await waitFor(() => expect(screen.getByText('Pick 3 of 6')).toBeInTheDocument());
  });

  it('closes the confirmation from the backdrop', async () => {
    const user = userEvent.setup();
    draftApi();
    renderWithSWR(<KioskPage />);
    await ready();

    await user.click(listPlayer('Bijan Robinson'));
    await user.click(screen.getByText('Ready to draft Bijan Robinson?').closest('.fixed')!);
    expect(screen.getByText('Select a player to proceed')).toBeInTheDocument();
  });

  it('reports a failed pick', async () => {
    const user = userEvent.setup();
    draftApi({ overrides: { 'POST /api/db/draft/7/pick': { status: 500, body: {} } } });
    renderWithSWR(<KioskPage />);
    await ready();

    await user.click(listPlayer('Bijan Robinson'));
    await user.click(screen.getByRole('button', { name: 'Draft Bijan Robinson' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to submit pick. Please try again.'));
  });

  it('tells the user when the player was already drafted (#27)', async () => {
    const user = userEvent.setup();
    draftApi({ overrides: { 'POST /api/db/draft/7/pick': { status: 409, body: { error: 'That player has already been drafted.' } } } });
    renderWithSWR(<KioskPage />);
    await ready();

    await user.click(listPlayer('Bijan Robinson'));
    await user.click(screen.getByRole('button', { name: 'Draft Bijan Robinson' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('That player has already been drafted.'));
  });

  it('applies realtime picks from the payload without refetching (#31)', async () => {
    const { fetchMock } = draftApi();
    renderWithSWR(<KioskPage />);
    await ready();
    const before = fetchMock.mock.calls.length;

    await realtimePick(sb, { ...pickRow(1), is_keeper: true });
    await realtimePick(sb, pickRow(2));

    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('Bob United has made pick #2', {
      description: 'Bijan Robinson (ATL) - RB',
      duration: 5000,
    });
    await waitFor(() => expect(screen.getByText('Pick 3 of 6')).toBeInTheDocument());
    expect(fetchMock.mock.calls.length).toBe(before);
  });

  it('announces a made pick it has not loaded yet', async () => {
    draftApi();
    renderWithSWR(<KioskPage />);
    await ready();

    await realtimePick(sb, { ...pickRow(1), id: 999 });
    expect(toast.success).toHaveBeenCalledWith('Alice FC has made pick #1', expect.anything());
  });

  it('logs subscription status and unsubscribes on unmount', async () => {
    draftApi();
    const { unmount } = renderWithSWR(<KioskPage />);
    await ready();

    subscriptionStatus(sb, 'SUBSCRIBED');
    subscriptionStatus(sb, 'CHANNEL_ERROR');
    expect(console.error).toHaveBeenCalledWith('Error subscribing to draft updates:', 'CHANNEL_ERROR');

    unmount();
    expect(sb.client.removeChannel).toHaveBeenCalled();
  });

  it('corrects a stale current_pick', async () => {
    draftApi({ overrides: { '/api/db/draft/7': { ...draft(1), current_pick: 1 } } });
    renderWithSWR(<KioskPage />);
    await ready();
    await waitFor(() => expect(screen.getByText('Pick 2 of 6')).toBeInTheDocument());
  });

  // #48: with the spinner now shown while there's no current pick, the kiosk has
  // to learn the draft finished (status comes from the draft, not the picks).
  it('heads to the board after making the final pick', async () => {
    const user = userEvent.setup();
    const { server } = draftApi({ made: 5 });
    renderWithSWR(<KioskPage />);
    await screen.findByText(/draft summary/);

    // The server marks the draft completed with the last pick, as submit_draft_pick does.
    server.draftOverrides = { status: 'completed', current_pick: 7 };
    await user.click(listPlayer('CeeDee Lamb'));
    await user.click(screen.getByRole('button', { name: 'Draft CeeDee Lamb' }));

    expect(await screen.findByText('Draft Completed')).toBeInTheDocument();
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith('/draft/7/board'));
  });

  it('heads to the board when another screen makes the final pick', async () => {
    draftApi({ made: 5 });
    renderWithSWR(<KioskPage />);
    await screen.findByText(/draft summary/);

    // submit_draft_pick fills the pick and completes the draft; both rows arrive over Realtime.
    await realtimePick(sb, pickRow(6));
    await realtimeDraft(sb, { status: 'completed', current_pick: 7 });

    expect(await screen.findByText('Draft Completed')).toBeInTheDocument();
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith('/draft/7/board'));
  });

  it('heads to the board when the draft is complete', async () => {
    draftApi({ made: 6, overrides: { '/api/db/draft/7': { ...draft(6), status: 'completed', current_pick: 7 } } });
    renderWithSWR(<KioskPage />);

    expect(await screen.findByText('Draft Completed')).toBeInTheDocument();
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith('/draft/7/board'));
  });
});
