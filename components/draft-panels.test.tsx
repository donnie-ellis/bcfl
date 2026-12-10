// Draft-room panels derived from draft state: status, team needs, breakdown.
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DraftStatus from './DraftStatus';
import TeamNeeds from './TeamNeeds';
import TeamBreakdown from './TeamBreakdown';
import { draft, leagueSettings, player, teams } from '@/test/fixtures';
import { setMobile } from '@/test/ui';
import type { Draft, Pick } from '@/lib/types';

describe('DraftStatus', () => {
  it('shows a skeleton until the draft and settings load', () => {
    render(<DraftStatus draft={null} leagueSettings={null} teams={teams} team={teams[0]} />);
    expect(screen.queryByText(/Round/)).not.toBeInTheDocument();
  });

  it('shows the round, who is up, progress and the last pick', () => {
    render(<DraftStatus draft={draft(2)} leagueSettings={leagueSettings} teams={teams} team={teams[0]} />);

    expect(screen.getByText('Round 1 Pick 3')).toBeInTheDocument();
    expect(screen.getByText('Pick 3 of 6')).toBeInTheDocument();
    // Snake order: Carol has picks 3 and 4, so she's both current and next.
    expect(screen.getAllByText('Carol Crushers')).toHaveLength(2);
    expect(screen.getByText('Last Picked Player (Bob United):')).toBeInTheDocument();
    expect(screen.getByText('Bijan Robinson', { selector: 'p' })).toBeInTheDocument();
    // Alice picks again at 6: three picks away.
    expect(screen.getByText("Picks until Alice FC's next pick:")).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('says "On the clock" when it is your pick and "On deck" when you are next', () => {
    const { rerender } = render(<DraftStatus draft={draft(2)} leagueSettings={leagueSettings} teams={teams} team={teams[2]} />);
    expect(screen.getByText('On the clock')).toBeInTheDocument();

    rerender(<DraftStatus draft={draft(1)} leagueSettings={leagueSettings} teams={teams} team={teams[2]} />);
    expect(screen.getByText('On deck')).toBeInTheDocument();
  });

  it('says so when nothing has been picked yet', () => {
    render(<DraftStatus draft={draft(0)} leagueSettings={leagueSettings} teams={teams} team={teams[0]} />);
    expect(screen.getByText('No players picked yet')).toBeInTheDocument();
  });

  // Known bug (#43): the badge renders the raw index (-1) instead of the
  // 'No more picks' display value. Flip to it() once fixed.
  it.fails('says "No more picks" when the team has no picks left', () => {
    render(<DraftStatus draft={draft(0)} leagueSettings={leagueSettings} teams={teams} team={{ ...teams[0], id: 999 }} />);
    expect(screen.getByText('No more picks')).toBeInTheDocument();
  });

  it('lists the next five picks on click', async () => {
    const user = userEvent.setup();
    render(<DraftStatus draft={draft(0)} leagueSettings={leagueSettings} teams={teams} team={teams[0]} />);
    await user.click(screen.getByText('Next Pick:'));
    expect(await screen.findByText('Next 5 Picks:')).toBeInTheDocument();
  });
});

const aliceDraft = (playerOverrides: object[]): Draft => {
  const d = draft(0);
  const alicePicks: Pick[] = playerOverrides.map((o, i) => ({
    ...d.picks[0],
    id: 900 + i,
    is_picked: true,
    player_id: 50 + i,
    player: player(50 + i, o),
  }));
  return { ...d, picks: [...alicePicks, ...d.picks] };
};

describe('TeamNeeds', () => {
  const needs = aliceDraft([
    { full_name: 'QB One', position: 'QB', fantasy_positions: ['QB'] },
    { full_name: 'RB One', position: 'RB', fantasy_positions: ['RB'] },
    { full_name: 'RB Two', position: 'RB', fantasy_positions: ['RB'] },
    { full_name: 'RB Three', position: 'RB', fantasy_positions: ['RB'] },
    { full_name: 'No Positions', position: null, fantasy_positions: null },
  ]);

  const cell = (position: string) => {
    const index = screen.getAllByRole('columnheader').findIndex(h => h.textContent === position);
    return screen.getAllByRole('cell')[index];
  };

  it('counts filled vs needed per starting slot, overflowing extras into flex', () => {
    render(<TeamNeeds leagueSettings={leagueSettings} draft={needs} teamId={10} teams={teams} />);

    expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['QB', 'RB', 'WR', 'TE', 'W/R/T']);
    expect(cell('QB')).toHaveTextContent('1/1');
    expect(cell('RB')).toHaveTextContent('3/2');
    expect(cell('WR')).toHaveTextContent('0/1');
    expect(cell('W/R/T')).toHaveTextContent('1/1');
  });

  it('lists who fills a slot in a popover', async () => {
    const user = userEvent.setup();
    render(<TeamNeeds leagueSettings={leagueSettings} draft={needs} teamId={10} teams={teams} />);

    await user.click(within(cell('W/R/T')).getByRole('button'));
    expect(await screen.findByText('W/R/T Players:')).toBeInTheDocument();
    expect(screen.getByText('RB Three - RB')).toBeInTheDocument();

    await user.click(within(cell('WR')).getByRole('button'));
    expect(await screen.findByText('No players drafted yet')).toBeInTheDocument();
  });

  // Known bug (#44): flex slots have no cap, so every overflow player lands in the
  // first flex slot (Q/W/R/T shows 4/1) and W/R stays empty. Flip to it()
  // once fixed.
  it.fails('spills overflow into the next flex slot once one is full', () => {
    const settings = {
      ...leagueSettings,
      roster_positions: [
        { roster_position: { position: 'QB', count: 1 } },
        { roster_position: { position: 'WR', count: 1 } },
        { roster_position: { position: 'Q/W/R/T', count: 1 } },
        { roster_position: { position: 'W/R', count: 1 } },
      ],
    };
    const d = aliceDraft([
      { position: 'QB', fantasy_positions: ['QB'] },
      { position: 'QB', fantasy_positions: ['QB'] },
      { position: 'QB', fantasy_positions: ['QB'] },
      { position: 'WR', fantasy_positions: ['WR'] },
      { position: 'WR', fantasy_positions: ['WR'] },
      { position: 'WR', fantasy_positions: ['WR'] },
    ]);
    render(<TeamNeeds leagueSettings={settings} draft={d} teamId={10} teams={teams} />);
    expect(cell('Q/W/R/T')).toHaveTextContent('1/1');
    expect(cell('W/R')).toHaveTextContent('1/1');
  });

  it('uses a compact grid on mobile', async () => {
    setMobile(true);
    const user = userEvent.setup();
    render(<TeamNeeds leagueSettings={leagueSettings} draft={needs} teamId={10} teams={teams} />);

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /QB/ }));
    expect(await screen.findByText('QB Players:')).toBeInTheDocument();
    expect(screen.getByText('QB One')).toBeInTheDocument();
  });
});

describe('TeamBreakdown', () => {
  it('shows each starting slot with its drafted players or what is still needed', () => {
    const d = aliceDraft([
      { full_name: 'QB One', team: 'BUF', position: 'QB', fantasy_positions: ['QB'] },
      { full_name: 'RB One', team: 'ATL', position: 'RB', fantasy_positions: ['RB'] },
      { full_name: 'Kicker', position: 'K', fantasy_positions: ['K'] },
    ]);
    d.picks.push({ ...d.picks[0], id: 999, player: null, player_id: 1 });
    render(<TeamBreakdown leagueSettings={leagueSettings} draft={d} teamId={10} teams={teams} />);

    expect(screen.getByText('QB One (BUF)')).toBeInTheDocument();
    expect(screen.getByText('RB One (ATL)')).toBeInTheDocument();
    expect(screen.getByText('1/1')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getAllByText('0/1')).toHaveLength(2);
    expect(screen.getAllByText('Need 1')).toHaveLength(2);
    expect(screen.queryByText('W/R/T')).not.toBeInTheDocument();
  });

  it('ignores other teams and unpicked slots', () => {
    render(<TeamBreakdown leagueSettings={leagueSettings} draft={draft(0)} teamId={10} teams={teams} />);
    expect(screen.getAllByText(/^Need/)).toHaveLength(4);
  });
});
