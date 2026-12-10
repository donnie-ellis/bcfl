// Presentational components: render-only, no data fetching.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppHeader from './AppHeader';
import TeamCard from './TeamCard';
import { TeamLogo } from './TeamLogo';
import PlayerDetails from './PlayerDetails';
import PlayerDetailsSkeleton from './PlayerDetailsSkeleton';
import PlayerCard from './PlayerCard';
import SubmitPickButton from './SubmitPicksButton';
import DraftSquare from './DraftSquare';
import RoundSquares from './RoundSquares';
import RecentPicks from './RecentPicks';
import DraftedPlayers from './DraftedPlayers';
import { draft, leagueSettings, picks, player, players, teams } from '@/test/fixtures';
import type { PickWithPlayerAndTeam } from '@/lib/types';

describe('AppHeader', () => {
  it('renders left/center/right slots and omits the nav without center content', () => {
    const { rerender } = render(<AppHeader left="L" center="C" right="R" className="extra" />);
    expect(screen.getByRole('banner')).toHaveClass('extra');
    expect(screen.getByRole('navigation')).toHaveTextContent('C');
    expect(screen.getByText('L')).toBeInTheDocument();
    expect(screen.getByText('R')).toBeInTheDocument();

    rerender(<AppHeader left="L" />);
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});

describe('TeamCard', () => {
  it('shows the team and its first manager', () => {
    render(<TeamCard team={teams[0]} />);
    expect(screen.getByText('Alice FC')).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('falls back to the manager email, then to "No manager"', () => {
    const { rerender } = render(<TeamCard team={teams[1]} />);
    expect(screen.getByText('bob@test.local')).toBeInTheDocument();
    rerender(<TeamCard team={teams[2]} />);
    expect(screen.getByText('No manager')).toBeInTheDocument();
  });

  it('renders a skeleton with no team', () => {
    const { container } = render(<TeamCard team={undefined} />);
    expect(container.querySelectorAll('[data-slot="skeleton"], .animate-pulse').length).toBeGreaterThan(0);
  });
});

describe('TeamLogo', () => {
  it('shows the team initial, or ? for an unknown team', () => {
    const { rerender } = render(<TeamLogo teamId={11} teams={teams} />);
    expect(screen.getByText('B')).toBeInTheDocument();
    rerender(<TeamLogo teamId={999} teams={teams} className="h-4" />);
    expect(screen.getByText('?')).toBeInTheDocument();
  });
});

describe('PlayerDetails', () => {
  it('prompts for a selection with no player', () => {
    render(<PlayerDetails player={null} />);
    expect(screen.getByText('Select a player to view details')).toBeInTheDocument();
  });

  it('shows status, positions (max 3 + overflow), team and ADP', () => {
    render(<PlayerDetails player={player(9, {
      full_name: 'Christian McCaffrey', status: 'Out', team: 'SF',
      fantasy_positions: ['RB', 'WR', 'TE', 'K'], adp_formatted: '1.01',
    })} />);
    expect(screen.getByText('Christian McCaffrey')).toBeInTheDocument();
    expect(screen.getByText('Out')).toBeInTheDocument();
    expect(screen.getByText('+1')).toBeInTheDocument();
    expect(screen.getByText('ADP: 1.01')).toBeInTheDocument();
    expect(screen.getByText('CM')).toBeInTheDocument();
  });

  it.each([[null, 'Active'], ['', 'Active'], ['Q', 'Q'], ['D', 'D']])('labels status %s', (status, label) => {
    render(<PlayerDetails player={player(1, { status, fantasy_positions: null, adp_formatted: null as never, full_name: null })} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText('NA')).toBeInTheDocument();
  });
});

describe('PlayerDetailsSkeleton', () => {
  it.each([
    [5, 5, 'On the clock'],
    [6, 5, 'On deck'],
    [9, 5, '4 picks away'],
  ])('pick %i with current pick %i says "%s"', (pick, current, label) => {
    render(<PlayerDetailsSkeleton pickNumber={pick} currentPickNumber={current} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('shows no badge without pick numbers', () => {
    render(<PlayerDetailsSkeleton />);
    expect(screen.getByText('Not yet picked')).toBeInTheDocument();
    expect(screen.queryByText(/picks away|On the clock|On deck/)).not.toBeInTheDocument();
  });
});

describe('PlayerCard', () => {
  it('selects an undrafted player on click and can add them to the queue', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const onAddToQueue = vi.fn();
    render(<PlayerCard player={players[0]} isDrafted={false} onClick={onClick} onAddToQueue={onAddToQueue} selectedPlayer={players[0]} />);

    await user.click(screen.getByText('Josh Allen', { selector: 'p' }));
    expect(onClick).toHaveBeenCalled();

    await user.click(screen.getByRole('button'));
    expect(onAddToQueue).toHaveBeenCalledWith(players[0]);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  // Known bug (#46): `player.full_name || 'NA'.split(' ')...` splits 'NA', not the
  // name, so the fallback shows the whole name. Flip to it() once fixed.
  it.fails('shows initials in the avatar fallback', () => {
    render(<PlayerCard player={players[0]} isDrafted={false} onClick={vi.fn()} />);
    expect(screen.getByText('JA')).toBeInTheDocument();
  });

  it('marks drafted players and ignores clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<PlayerCard player={players[1]} isDrafted onClick={onClick} onAddToQueue={vi.fn()} fadeDrafted flat />);

    expect(screen.getByText('Drafted')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    await user.click(screen.getByText('Bijan Robinson', { selector: 'p' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('shows status details in a tooltip', async () => {
    const user = userEvent.setup();
    render(<PlayerCard player={players[2]} isDrafted={false} onClick={vi.fn()} />);
    await user.hover(screen.getByText('Justin Jefferson', { selector: 'p' }));
    expect((await screen.findAllByText('Q')).length).toBeGreaterThan(0);
  });

  it.each([[null, 'Active'], ['', 'Active'], ['D', 'D'], ['IR', 'Injured Reserve']])('tooltip labels status %s', async (status, label) => {
    const user = userEvent.setup();
    render(<PlayerCard player={player(1, { status, team: null, full_name: null })} isDrafted={false} onClick={vi.fn()} />);
    await user.hover(screen.getByText('RB'));
    expect((await screen.findAllByText(label)).length).toBeGreaterThan(0);
  });
});

describe('SubmitPickButton', () => {
  const base = { selectedPlayer: players[0], currentPick: picks()[0], onSubmitPick: vi.fn(), isPickSubmitting: false };

  it('waits when it is not your pick', () => {
    render(<SubmitPickButton {...base} isCurrentUserPick={false} />);
    expect(screen.getByRole('button')).toHaveTextContent('Waiting for your turn...');
    expect(screen.getByRole('button')).toBeDisabled();
  });

  it('asks for a selection, then offers to draft the selected player', async () => {
    const user = userEvent.setup();
    const onSubmitPick = vi.fn();
    const { rerender } = render(<SubmitPickButton {...base} selectedPlayer={null} isCurrentUserPick />);
    expect(screen.getByRole('button')).toHaveTextContent('Select a player to draft');

    rerender(<SubmitPickButton {...base} onSubmitPick={onSubmitPick} isCurrentUserPick className="x" />);
    await user.click(screen.getByRole('button', { name: 'Draft Josh Allen' }));
    expect(onSubmitPick).toHaveBeenCalled();
  });

  it('shows progress while submitting', () => {
    render(<SubmitPickButton {...base} isCurrentUserPick isPickSubmitting />);
    expect(screen.getByRole('button')).toHaveTextContent('...drafting Josh Allen');
    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('DraftSquare', () => {
  const [made, open] = [picks(1)[0], picks(1)[1]] as PickWithPlayerAndTeam[];

  it('shows the drafted player, keeper badge and overall pick', () => {
    render(<DraftSquare pick={{ ...made, is_keeper: true }} isCurrentPick={false} />);
    expect(screen.getByText('Josh Allen', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('K')).toBeInTheDocument();
    expect(screen.getByText('BUF - QB')).toBeInTheDocument();
    expect(screen.getByText('Overall: 1')).toBeInTheDocument();
  });

  it('shows the team for an open pick', () => {
    render(<DraftSquare pick={open} isCurrentPick />);
    expect(screen.getByText('Bob United')).toBeInTheDocument();
    expect(screen.getByText('-')).toBeInTheDocument();
  });

  it('renders skeletons while loading', () => {
    render(<DraftSquare pick={open} isLoading />);
    expect(screen.queryByText('Bob United')).not.toBeInTheDocument();
  });

  it('opens commissioner actions in a popover', async () => {
    const user = userEvent.setup();
    render(<DraftSquare pick={{ ...open, team: null }} onSquareHover={() => <span>actions!</span>} />);
    await user.click(screen.getByRole('button'));
    expect(await screen.findByText('actions!')).toBeInTheDocument();
    expect(screen.getByText('?')).toBeInTheDocument();
  });

  it('renders a plain square when there are no actions', () => {
    render(<DraftSquare pick={open} onSquareHover={() => null} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('RoundSquares', () => {
  const d = draft(2) as never;

  it('renders every pick, or only the current round', () => {
    const { rerender } = render(<RoundSquares draft={d} leagueSettings={leagueSettings} teams={teams} currentRound={1} />);
    expect(screen.getAllByText(/^Overall:/)).toHaveLength(6);

    rerender(<RoundSquares draft={d} leagueSettings={leagueSettings} teams={teams} currentRound={2} currentRoundOnly />);
    expect(screen.getAllByText(/^Overall:/).map(e => e.textContent)).toEqual(['Overall: 4', 'Overall: 5', 'Overall: 6']);
  });

  it('shows placeholders until settings and teams load', () => {
    render(<RoundSquares draft={d} leagueSettings={null} teams={null} currentRound={1} />);
    expect(screen.queryByText(/^Overall:/)).not.toBeInTheDocument();
  });
});

describe('RecentPicks', () => {
  it('lists earlier picks newest first', () => {
    const d = draft(4);
    d.picks[1] = { ...d.picks[1], player: null };
    d.picks[2] = { ...d.picks[2], is_picked: false, team: null };
    render(<RecentPicks draft={{ ...d, current_pick: 5 }} />);
    const items = screen.getAllByRole('listitem').map(li => li.textContent);
    expect(items).toEqual([' - ', 'Player not availableBob United', 'Josh Allen (BUF) - QBAlice FC']);
  });

  it('shows team fallback text', () => {
    const d = draft(2);
    d.picks[0] = { ...d.picks[0], team: null };
    render(<RecentPicks draft={{ ...d, current_pick: 3 }} />);
    expect(screen.getByText('Team not available')).toBeInTheDocument();
  });

  it('renders nothing before the draft starts', () => {
    const { container } = render(<RecentPicks draft={{ ...draft(), current_pick: null }} />);
    expect(container).toBeEmptyDOMElement();
    render(<RecentPicks draft={null} />);
  });
});

describe('DraftedPlayers', () => {
  it("lists a team's picks in order with placeholders for future picks", () => {
    render(<DraftedPlayers picks={picks(1)} teamId={10} teamName="Alice FC" currentPick={2} className="x" />);
    expect(screen.getByText("Alice FC's team")).toBeInTheDocument();
    expect(screen.getByText('Round 1, Pick 1 (Overall: 1)')).toBeInTheDocument();
    expect(screen.getByText('Round 2, Pick 3 (Overall: 6)')).toBeInTheDocument();
    expect(screen.getByText('Josh Allen', { selector: 'h3' })).toBeInTheDocument();
    expect(screen.getByText('4 picks away')).toBeInTheDocument();
  });

  it('falls back to a generic heading', () => {
    render(<DraftedPlayers picks={[]} teamId={10} teamName={undefined} />);
    expect(screen.getByText('Team')).toBeInTheDocument();
  });

  it('throws without picks', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<DraftedPlayers picks={undefined} teamId={10} teamName="x" />)).toThrow('Picks are not present');
  });
});

