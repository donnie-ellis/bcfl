import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import CreateDraftDialog from './CreateDraftDialog';
import { leagueSettings, teams } from '@/test/fixtures';
import { mockFetch } from '@/test/http';
import { navigation } from '@/test/next';

const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
});

const open = async (settings: unknown = leagueSettings, onDraftCreated = vi.fn()) => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  render(<CreateDraftDialog leagueId={1} teams={teams} leagueSettings={settings as never} onDraftCreated={onDraftCreated} />);
  await user.click(screen.getByRole('button', { name: 'Create a new draft' }));
  return { user, onDraftCreated };
};

const createDraft = async (user: ReturnType<typeof userEvent.setup>, name = '2026') => {
  await user.type(screen.getByPlaceholderText('Draft Name'), name);
  await user.click(screen.getByRole('button', { name: 'Create Draft' }));
};

const happyPath = (overrides: Record<string, unknown> = {}) => {
  let importPolls = 0;
  let adpPolls = 0;
  return mockFetch({
    'POST /api/db/draft': { draftId: 42, importJobId: 'imp' },
    '/api/db/importJob/imp': () => (++importPolls < 2 ? { status: 'in_progress', progress: 100 } : { status: 'complete', progress: 3000 }),
    'POST /api/db/draft/42/players/adp': { jobId: 'adp' },
    '/api/db/importJob/adp': () => (++adpPolls < 2 ? { status: 'in_progress', progress: 40 } : { status: 'complete', progress: 100 }),
    '/api/db/league/1/drafts': [{ id: 42 }],
    ...overrides,
  });
};

describe('CreateDraftDialog', () => {
  it('requires a draft name', async () => {
    const fetchMock = mockFetch({});
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: 'Create Draft' }));
    expect(toast.error).toHaveBeenCalledWith('Please enter a draft name');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('creates a snake draft sized from the roster (excluding IR), imports players, loads ADP, then opens it', async () => {
    const fetchMock = happyPath();
    const { user, onDraftCreated } = await open();

    await createDraft(user);

    const body = JSON.parse(fetchMock.mock.calls[0][1]!.body as string);
    // Fixture roster: 1+2+1+1+1+2 = 8 slots (IR excluded) x 3 teams.
    expect(body).toMatchObject({ leagueId: 1, draftName: '2026', rounds: 8, totalPicks: 24, status: 'pending' });
    expect(JSON.parse(body.draftOrder)).toEqual({ 10: 1, 11: 2, 12: 3 });
    expect(JSON.parse(body.orderedTeams)).toEqual([
      { team_id: 10, name: 'Alice FC' }, { team_id: 11, name: 'Bob United' }, { team_id: 12, name: 'Carol Crushers' },
    ]);

    await tick(2000);
    expect(toast.loading).toHaveBeenCalledWith('Importing players... 100 players imported', { id: 'toast-id' });
    expect(screen.getByText('100 players imported')).toBeInTheDocument();
    await tick(2000);
    expect(toast.success).toHaveBeenCalledWith('Importing players completed. Imported 3000 players.', { id: 'toast-id' });

    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/players/adp'))).toBe(true));
    const adpBody = JSON.parse(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/players/adp'))![1]!.body as string);
    expect(adpBody).toEqual({ leagueId: 1, scoringType: 'ppr', numTeams: 3 });
    // The draft only opens once ADP is done.
    expect(navigation.router.push).not.toHaveBeenCalled();

    await tick(2000);
    expect(toast.loading).toHaveBeenCalledWith('Updating ADP... 40%', { id: 'toast-id' });
    await tick(2000);
    expect(toast.success).toHaveBeenCalledWith('ADP update completed', { id: 'toast-id' });

    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith('/draft/42'));
    expect(onDraftCreated).toHaveBeenCalledWith([{ id: 42 }]);
  });

  it.each([
    ['ADP completes', {}],
    ['the ADP job fails', { '/api/db/importJob/adp': { status: 'error' } }],
    ['the ADP job cannot start', { 'POST /api/db/draft/42/players/adp': { status: 500, body: {} } }],
  ])('finalizes exactly once when %s (#47)', async (_label, overrides) => {
    happyPath(overrides);
    const { user, onDraftCreated } = await open();
    await createDraft(user);

    await tick(10000);
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalled());
    await tick(10000);

    expect(navigation.router.push).toHaveBeenCalledTimes(1);
    expect(onDraftCreated).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.success).mock.calls.filter(([m]) => String(m).startsWith('Draft creation completed'))).toHaveLength(1);
  });

  it('defaults to 15 rounds and standard scoring without settings, proceeding without ADP', async () => {
    const fetchMock = happyPath();
    const { user } = await open(null);

    await createDraft(user);
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toMatchObject({ rounds: 15, totalPicks: 45 });

    await tick(4000);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to update ADP. Proceeding without ADP.', { id: 'toast-id' }));
    expect(navigation.router.push).toHaveBeenCalledWith('/draft/42');
  });

  it('uses standard scoring when receptions are worth nothing', async () => {
    const fetchMock = happyPath();
    const { user } = await open({ ...leagueSettings, stat_categories: [{ name: 'Rec', value: 0 }] });
    await createDraft(user);
    await tick(4000);
    await waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith('/players/adp'))).toBe(true));
    const adpBody = JSON.parse(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/players/adp'))![1]!.body as string);
    expect(adpBody.scoringType).toBe('standard');
  });

  it.each([
    ['the ADP job fails', { '/api/db/importJob/adp': { status: 'error' } }, 'ADP update encountered an error. Proceeding without ADP.'],
    ['the ADP progress check fails', { '/api/db/importJob/adp': { status: 500, body: {} } }, 'ADP update encountered an error. Proceeding without ADP.'],
    ['the ADP job cannot start', { 'POST /api/db/draft/42/players/adp': { status: 500, body: {} } }, 'Failed to update ADP. Proceeding without ADP.'],
  ])('still opens the draft when %s', async (_label, overrides, message) => {
    happyPath(overrides);
    const { user } = await open();
    await createDraft(user);
    await tick(6000);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message, { id: 'toast-id' }));
    expect(navigation.router.push).toHaveBeenCalledWith('/draft/42');
  });

  it.each([
    ['the create request fails', { 'POST /api/db/draft': { status: 500, body: { error: 'nope' } } }],
    ['the create request fails without a message', { 'POST /api/db/draft': { status: 500, body: {} } }],
    ['no draft id comes back', { 'POST /api/db/draft': { importJobId: 'imp' } }],
    ['the player import fails', { '/api/db/importJob/imp': { status: 'error' } }],
    ['the import progress check fails', { '/api/db/importJob/imp': { status: 500, body: {} } }],
  ])('shows an error when %s', async (_label, overrides) => {
    happyPath(overrides);
    const { user } = await open();
    await createDraft(user);
    await tick(2000);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to create draft. Please try again.', { id: 'toast-id' }));
    expect(navigation.router.push).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Create Draft' })).toBeEnabled();
  });

  it('still navigates when refreshing the draft list fails', async () => {
    happyPath({ '/api/db/league/1/drafts': { status: 500, body: {} } });
    const { user, onDraftCreated } = await open();
    await createDraft(user);
    // Import and ADP each take two polls before the draft is finalized.
    await tick(8000);
    await waitFor(() => expect(navigation.router.push).toHaveBeenCalledWith('/draft/42'));
    expect(onDraftCreated).not.toHaveBeenCalled();
  });

  it('reports an error while finalizing', async () => {
    happyPath({ '/api/db/league/1/drafts': () => { throw new Error('offline'); } });
    vi.mocked(navigation.router.push).mockImplementationOnce(() => { throw new Error('nav'); });
    const { user } = await open();
    await createDraft(user);
    // Import and ADP each take two polls before the draft is finalized.
    await tick(8000);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Error occurred while finalizing draft. Please check the dashboard.', { id: 'toast-id' }));
  });

  it('clears the name when closed', async () => {
    mockFetch({});
    const { user } = await open();
    await user.type(screen.getByPlaceholderText('Draft Name'), 'temp');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Create a new draft' }));
    expect(screen.getByPlaceholderText('Draft Name')).toHaveValue('');
  });
});
