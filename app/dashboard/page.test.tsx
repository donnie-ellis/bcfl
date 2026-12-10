import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import DashboardPage from './page';
import { draft, league, leagueSettings, teams } from '@/test/fixtures';
import { mockFetch } from '@/test/http';
import { navigation } from '@/test/next';
import { mockBrowserSupabase } from '@/test/ui';

vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
// The create-draft flow has its own tests; here we only need its callback.
vi.mock('@/components/CreateDraftDialog', () => ({
  default: ({ onDraftCreated }: { onDraftCreated: (d: unknown[]) => void }) => (
    <button onClick={() => onDraftCreated([{ ...draft(0), id: 99, name: 'Fresh Draft' }])}>Create a new draft</button>
  ),
}));

const drafts = [draft(2), { ...draft(0), id: 8, name: 'Mock Draft', current_pick: null, created_at: null, updated_at: null }];

const api = (overrides: Record<string, unknown> = {}) => mockFetch({
  '/api/db/league': league,
  '/api/db/league/1/isCommissioner': { isCommissioner: true },
  '/api/db/league/1/teams': teams,
  '/api/db/league/1/settings': leagueSettings,
  '/api/db/league/1/drafts': drafts,
  ...overrides,
});

beforeEach(() => {
  mockBrowserSupabase(null);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('DashboardPage', () => {
  it('shows the league, its drafts, teams and settings', async () => {
    const user = userEvent.setup();
    api();
    render(<DashboardPage />);

    expect(await screen.findByText('BCFL')).toBeInTheDocument();
    expect(screen.getByText('2026 Draft')).toBeInTheDocument();
    expect(screen.getByText('Picks Left: 3')).toBeInTheDocument();
    expect(screen.getByText('Current Pick: Team N/A')).toBeInTheDocument();
    expect(screen.getAllByText('Start Time: N/A')).toHaveLength(1);
    expect(screen.getByText('ppr')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /League Settings/ })).toHaveAttribute('href', '/dashboard/settings');

    await user.click(screen.getByRole('button', { name: 'Teams' }));
    expect(screen.getByText('Bob United')).toBeInTheDocument();
    await user.hover(screen.getByText('Alice FC'));
    expect(await screen.findByText('Team Manager')).toBeInTheDocument();
    expect(screen.getByText('owner')).toBeInTheDocument();
    await user.unhover(screen.getByText('Alice FC'));
    await user.hover(screen.getByText('Carol Crushers'));
    expect(await screen.findByText('No manager assigned')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Roster Positions' }));
    expect(screen.getByText('W/R/T')).toBeInTheDocument();
    expect(screen.getAllByText('(O)').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Scoring Categories' }));
    const scoring = screen.getByRole('columnheader', { name: 'Points' }).closest('table')!;
    expect(within(scoring).getByText('1')).toBeInTheDocument();
    expect(within(scoring).getByText('10 "Rushing Yards" = 1 point')).toBeInTheDocument();
    expect(within(scoring).getByText('N/A')).toBeInTheDocument();
  });

  it('opens a draft when its card is clicked', async () => {
    const user = userEvent.setup();
    api();
    render(<DashboardPage />);
    await user.click(await screen.findByText('Mock Draft'));
    expect(navigation.router.push).toHaveBeenCalledWith('/draft/8');
  });

  it('lets the commissioner delete a draft after confirming', async () => {
    const user = userEvent.setup();
    const fetchMock = api({ 'DELETE /api/db/draft/8': { message: 'ok' } });
    render(<DashboardPage />);
    await screen.findByText('Mock Draft');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByText('Mock Draft')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/db/draft/8', { method: 'DELETE' });
    expect(toast.success).toHaveBeenCalledWith('Draft deleted successfully', { id: 'toast-id' });
    expect(navigation.router.push).not.toHaveBeenCalled();
  });

  it('keeps the draft and reports a failed delete', async () => {
    const user = userEvent.setup();
    api({ 'DELETE /api/db/draft/8': { status: 500, body: {} } });
    render(<DashboardPage />);
    await screen.findByText('Mock Draft');

    await user.click(screen.getAllByRole('button', { name: 'Delete' })[1]);
    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Failed to delete draft. Please try again.', { id: 'toast-id' }));
    expect(screen.getByText('Mock Draft')).toBeInTheDocument();
  });

  it('adds newly created drafts', async () => {
    const user = userEvent.setup();
    api();
    render(<DashboardPage />);
    await user.click(await screen.findByRole('button', { name: 'Create a new draft' }));
    expect(screen.getByText('Fresh Draft')).toBeInTheDocument();
    expect(screen.queryByText('Mock Draft')).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith('Draft created successfully');
  });

  it('shows a manager’s read-only view with empty states', async () => {
    api({
      '/api/db/league': { ...league, logo_url: null, num_teams: null },
      '/api/db/league/1/isCommissioner': { isCommissioner: false },
      '/api/db/league/1/settings': { status: 404, body: {} },
      '/api/db/league/1/drafts': [],
    });
    render(<DashboardPage />);

    expect(await screen.findByText('No drafts created yet.')).toBeInTheDocument();
    expect(screen.getByText('No league settings configured yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /League Settings|Set them up/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('offers setup to a commissioner with no settings yet', async () => {
    api({ '/api/db/league/1/settings': { status: 404, body: {} } });
    render(<DashboardPage />);
    expect(await screen.findByRole('link', { name: 'Set them up' })).toHaveAttribute('href', '/dashboard/settings');
  });

  it('skips the sections whose requests fail', async () => {
    api({
      '/api/db/league/1/isCommissioner': { status: 500, body: {} },
      '/api/db/league/1/teams': { status: 500, body: {} },
      '/api/db/league/1/drafts': { status: 500, body: {} },
    });
    render(<DashboardPage />);
    expect(await screen.findByText('No drafts created yet.')).toBeInTheDocument();
  });

  it('stays on the loading skeleton when the league fails to load', async () => {
    api({ '/api/db/league': { status: 500, body: {} } });
    render(<DashboardPage />);
    await waitFor(() => expect(console.error).toHaveBeenCalledWith('Failed to fetch league data:', expect.any(Error)));
    expect(screen.queryByText('BCFL')).not.toBeInTheDocument();
  });
});
