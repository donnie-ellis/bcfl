import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import SettingsForm from './SettingsForm';
import { league, leagueSettings, rosterPositions, statCategories, teams } from '@/test/fixtures';
import { mockFetch } from '@/test/http';

const api = (overrides: Record<string, unknown> = {}) => mockFetch({
  '/api/db/league': league,
  '/api/db/league/1/settings': leagueSettings,
  '/api/db/league/1/teams': teams,
  'POST /api/db/league/1': (init: RequestInit) => ({ ...league, ...JSON.parse(init.body as string) }),
  'POST /api/db/league/1/settings': { message: 'ok' },
  'POST /api/db/league/1/teams': { data: [{ ...teams[2], id: 13, name: 'New Team' }] },
  'DELETE /api/db/league/1/teams': { message: 'ok' },
  'POST /api/admin/invite': { message: 'ok' },
  ...overrides,
});

const bodyOf = (fetchMock: ReturnType<typeof mockFetch>, method: string, path: string) =>
  fetchMock.mock.calls
    .filter(([u, i]) => String(u) === path && (i?.method ?? 'GET') === method)
    .map(([, i]) => JSON.parse(i!.body as string));

const openTab = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await screen.findByRole('tab', { name: 'League' });
  await user.click(screen.getByRole('tab', { name }));
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('SettingsForm', () => {
  it('shows loading, then the league tab', async () => {
    api();
    render(<SettingsForm />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('BCFL')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/dashboard');
  });

  it('saves league basics on blur', async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    render(<SettingsForm />);

    const name = await screen.findByDisplayValue('BCFL');
    await user.clear(name);
    await user.type(name, 'Bent City');
    await user.tab();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('League updated'));

    const [logo, season, numTeams] = [
      screen.getByDisplayValue('https://img.test/league.png'),
      screen.getByDisplayValue('2026'),
      screen.getByDisplayValue('3'),
    ];
    await user.clear(logo); await user.type(logo, 'x.png'); await user.tab();
    await user.clear(season); await user.type(season, '2027'); await user.tab();
    await user.clear(numTeams); await user.tab();

    await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/api/db/league/1')).toEqual([
      { name: 'Bent City' }, { logo_url: 'x.png' }, { season: 2027 }, { num_teams: null },
    ]));
  });

  it('reports a failed league save', async () => {
    const user = userEvent.setup();
    api({ 'POST /api/db/league/1': { status: 500, body: {} } });
    render(<SettingsForm />);
    await user.click(await screen.findByDisplayValue('BCFL'));
    await user.tab();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save league'));
  });

  it('saves draft/scoring types and toggles, merged into the existing settings', async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    render(<SettingsForm />);

    const draftType = await screen.findByDisplayValue('snake');
    await user.clear(draftType); await user.type(draftType, 'auction'); await user.tab();
    const scoring = screen.getByDisplayValue('ppr');
    await user.clear(scoring); await user.type(scoring, 'half'); await user.tab();
    const [playoffs, faab] = screen.getAllByRole('switch');
    await user.click(playoffs);
    await user.click(faab);

    await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/api/db/league/1/settings')).toHaveLength(4));
    const saves = bodyOf(fetchMock, 'POST', '/api/db/league/1/settings');
    expect(saves[0]).toMatchObject({ draft_type: 'auction', scoring_type: 'ppr' });
    expect(saves[1]).toMatchObject({ scoring_type: 'half' });
    expect(saves[2]).toMatchObject({ uses_playoff: false });
    expect(saves[3]).toMatchObject({ uses_faab: true });
    expect(toast.success).toHaveBeenCalledWith('Settings saved');
  });

  it('reports a failed settings save', async () => {
    const user = userEvent.setup();
    api({ 'POST /api/db/league/1/settings': { status: 500, body: {} } });
    render(<SettingsForm />);
    await user.click((await screen.findAllByRole('switch'))[0]);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to save settings'));
  });

  it('edits roster positions and scoring categories, then saves both', async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    render(<SettingsForm />);
    await openTab(user, 'Roster & Scoring');

    const positions = screen.getAllByPlaceholderText('Position (e.g. QB, W/R/T, BN)');
    expect(positions).toHaveLength(rosterPositions.length);
    await user.click(screen.getByRole('button', { name: /Add Position/ }));
    const newPosition = screen.getAllByPlaceholderText('Position (e.g. QB, W/R/T, BN)').at(-1)!;
    await user.type(newPosition, 'K');
    const counts = screen.getAllByPlaceholderText('Count');
    await user.clear(counts.at(-1)!);
    await user.type(counts.at(-1)!, '2');
    await user.clear(counts[0]);
    // first trash button belongs to the first roster row (QB)
    await user.click(screen.getAllByRole('button').filter(b => b.querySelector('.lucide-trash2, .lucide-trash-2'))[0]);

    await user.click(screen.getByRole('button', { name: /Add Category/ }));
    const names = screen.getAllByPlaceholderText('Name (e.g. Rec)');
    await user.type(names.at(-1)!, 'PassTD');
    await user.type(screen.getAllByPlaceholderText('Display name').at(-1)!, 'Passing TDs');
    const points = screen.getAllByPlaceholderText('Points');
    await user.type(points.at(-1)!, '4');
    await user.clear(points[0]);
    const trash = screen.getAllByRole('button').filter(b => b.querySelector('.lucide-trash2, .lucide-trash-2'));
    await user.click(trash[rosterPositions.length]); // first stat row (Rec)

    await user.click(screen.getByRole('button', { name: 'Save Roster & Scoring' }));

    await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/api/db/league/1/settings')).toHaveLength(1));
    const [saved] = bodyOf(fetchMock, 'POST', '/api/db/league/1/settings');
    expect(saved.roster_positions.map((p: { roster_position: { position: string; count: number } }) => p.roster_position))
      .toEqual([...rosterPositions.slice(1).map(p => ({ ...p.roster_position })), { position: 'K', count: 2 }]);
    expect(saved.stat_categories.map((c: { name: string; value: number }) => [c.name, c.value]))
      .toEqual([['Rush Yds', 0.1], ['Fum', null], ['PassTD', 4]]);
    expect(saved.stat_categories.at(-1)).toMatchObject({ display_name: 'Passing TDs', stat_id: statCategories.length + 1 });
  });

  it('adds, renames, re-logos and deletes teams', async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    render(<SettingsForm />);
    await openTab(user, 'Teams');

    await user.click(screen.getByRole('button', { name: /Add Team/ }));
    expect(await screen.findByDisplayValue('New Team')).toBeInTheDocument();

    const alice = screen.getByDisplayValue('Alice FC');
    await user.type(alice, '!');
    await user.tab();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Team saved'));
    const logo = screen.getByDisplayValue('https://img.test/alice.png');
    await user.clear(logo);
    await user.type(logo, 'a.png');
    await user.tab();

    const row = screen.getByDisplayValue('Bob United').closest('tr')!;
    await user.click(within(row).getByRole('button'));
    await waitFor(() => expect(screen.queryByDisplayValue('Bob United')).not.toBeInTheDocument());

    expect(bodyOf(fetchMock, 'POST', '/api/db/league/1/teams')).toEqual([
      [{ name: 'New Team' }],
      [{ id: 10, name: 'Alice FC!', logo_url: 'https://img.test/alice.png' }],
      [{ id: 10, name: 'Alice FC!', logo_url: 'a.png' }],
    ]);
    expect(bodyOf(fetchMock, 'DELETE', '/api/db/league/1/teams')).toEqual([{ teamId: 11 }]);
  });

  it('reports team save, add and delete failures', async () => {
    const user = userEvent.setup();
    api({
      'POST /api/db/league/1/teams': { status: 500, body: {} },
      'DELETE /api/db/league/1/teams': { status: 500, body: {} },
    });
    render(<SettingsForm />);
    await openTab(user, 'Teams');

    await user.click(screen.getByRole('button', { name: /Add Team/ }));
    await user.click(screen.getByDisplayValue('Alice FC'));
    await user.tab();
    await user.click(within(screen.getByDisplayValue('Bob United').closest('tr')!).getByRole('button'));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to delete team'));
    expect(toast.error).toHaveBeenCalledWith('Failed to add team');
    expect(toast.error).toHaveBeenCalledWith('Failed to save team');
    expect(screen.getByDisplayValue('Bob United')).toBeInTheDocument();
  });

  it('invites a manager, optionally to a team', async () => {
    const user = userEvent.setup();
    const fetchMock = api();
    render(<SettingsForm />);
    await openTab(user, 'Managers');

    await user.click(screen.getByRole('button', { name: 'Send Invite' }));
    expect(toast.error).toHaveBeenCalledWith('Enter an email address');

    await user.type(screen.getByPlaceholderText('manager@example.com'), 'new@test.local');
    await user.selectOptions(screen.getByRole('combobox'), 'Carol Crushers');
    await user.click(screen.getByRole('button', { name: 'Send Invite' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Invite sent to new@test.local'));
    expect(screen.getByPlaceholderText('manager@example.com')).toHaveValue('');

    await user.type(screen.getByPlaceholderText('manager@example.com'), 'solo@test.local');
    await user.click(screen.getByRole('button', { name: 'Send Invite' }));
    await waitFor(() => expect(bodyOf(fetchMock, 'POST', '/api/admin/invite')).toEqual([
      { email: 'new@test.local', teamId: 12 },
      { email: 'solo@test.local' },
    ]));
  });

  it('shows the server’s invite error', async () => {
    const user = userEvent.setup();
    api({ 'POST /api/admin/invite': { status: 500, body: { error: 'Failed to send invite' } } });
    render(<SettingsForm />);
    await openTab(user, 'Managers');
    await user.type(screen.getByPlaceholderText('manager@example.com'), 'x@test.local');
    await user.click(screen.getByRole('button', { name: 'Send Invite' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to send invite'));
  });

  it('falls back to a generic invite error', async () => {
    const user = userEvent.setup();
    api({ 'POST /api/admin/invite': { status: 500, body: {} } });
    render(<SettingsForm />);
    await openTab(user, 'Managers');
    await user.type(screen.getByPlaceholderText('manager@example.com'), 'x@test.local');
    await user.click(screen.getByRole('button', { name: 'Send Invite' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to send invite'));
  });

  it('starts empty when the league has no settings or teams yet', async () => {
    const user = userEvent.setup();
    api({ '/api/db/league/1/settings': { status: 404, body: {} }, '/api/db/league/1/teams': { status: 500, body: {} } });
    render(<SettingsForm />);
    expect(await screen.findByPlaceholderText('snake, auction, linear')).toHaveValue('');
    await openTab(user, 'Roster & Scoring');
    expect(screen.queryByPlaceholderText('Count')).not.toBeInTheDocument();
  });

  it('reports a failed load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    render(<SettingsForm />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to load league settings'));
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });
});
