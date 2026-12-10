// Small, internally consistent draft fixture for UI tests: one league, three
// teams, a two-round snake draft (6 picks), and a handful of players.
import type { Draft, League, LeagueSettings, Pick, Player, PlayerWithADP, Team } from '@/lib/types';

export const league = { id: 1, name: 'BCFL', logo_url: 'https://img.test/league.png', season: 2026, num_teams: 3, current_week: 1, created_at: '', updated_at: '' } as League;

const member = (user_id: string, display_name: string | null, email: string) =>
  ({ user_id, display_name, email, avatar_url: null, role: 'owner' as const });

export const teams: Team[] = [
  { id: 10, league_id: 1, name: 'Alice FC', logo_url: 'https://img.test/alice.png', draft_position: 1, created_at: '', updated_at: '', members: [member('u-alice', 'Alice', 'alice@test.local')] },
  { id: 11, league_id: 1, name: 'Bob United', logo_url: null, draft_position: 2, created_at: '', updated_at: '', members: [member('u-bob', null, 'bob@test.local')] },
  { id: 12, league_id: 1, name: 'Carol Crushers', logo_url: null, draft_position: 3, created_at: '', updated_at: '', members: [] },
];

export const player = (id: number, overrides: Partial<PlayerWithADP & Player> = {}) => ({
  id,
  sleeper_id: `s${id}`,
  full_name: `Player ${id}`,
  first_name: 'Player',
  last_name: String(id),
  position: 'RB',
  fantasy_positions: ['RB'],
  team: 'KC',
  status: null,
  injury_status: null,
  number: id,
  headshot_url: `https://img.test/${id}.jpg`,
  adp: id,
  adp_formatted: `1.0${id}`,
  source_id: null,
  draft_id: 7,
  is_picked: false,
  percent_drafted: null,
  active: true,
  search_rank: id,
  ...overrides,
}) as PlayerWithADP & Player;

export const players = [
  player(1, { full_name: 'Josh Allen', position: 'QB', fantasy_positions: ['QB'], team: 'BUF' }),
  player(2, { full_name: 'Bijan Robinson', position: 'RB', fantasy_positions: ['RB'], team: 'ATL' }),
  player(3, { full_name: 'Justin Jefferson', position: 'WR', fantasy_positions: ['WR'], team: 'MIN', status: 'Q' }),
  player(4, { full_name: 'Travis Kelce', position: 'TE', fantasy_positions: ['TE'], team: 'KC', adp: null as never }),
  player(5, { full_name: 'Breece Hall', position: 'RB', fantasy_positions: ['RB'], team: 'NYJ', status: 'Out' }),
  player(6, { full_name: 'CeeDee Lamb', position: 'WR', fantasy_positions: ['WR'], team: 'DAL' }),
];

const ORDER = [10, 11, 12, 12, 11, 10];

/** Picks for the 2-round snake draft; the first `made` picks are filled with players 1..made. */
export const picks = (made = 0): Pick[] =>
  ORDER.map((team_id, i) => {
    const total = i + 1;
    const isPicked = total <= made;
    return {
      id: 100 + total,
      draft_id: 7,
      team_id,
      player_id: isPicked ? players[i].id : null,
      pick_number: (i % 3) + 1,
      round_number: Math.floor(i / 3) + 1,
      total_pick_number: total,
      is_keeper: false,
      is_picked: isPicked,
      picked_by: null,
      created_at: '',
      updated_at: '',
      player: isPicked ? players[i] : null,
      team: teams.find(t => t.id === team_id)!,
    } as Pick;
  });

export const draft = (made = 0, overrides: Partial<Draft> = {}): Draft => ({
  id: 7,
  league_id: 1,
  name: '2026 Draft',
  rounds: 2,
  total_picks: 6,
  current_pick: made + 1,
  status: 'pending',
  draft_order: null,
  created_at: '2026-08-01T12:00:00Z',
  updated_at: '2026-08-01T12:00:00Z',
  picks: picks(made),
  ...overrides,
} as Draft);

export const rosterPositions = [
  { roster_position: { position: 'QB', count: 1, position_type: 'O' } },
  { roster_position: { position: 'RB', count: 2, position_type: 'O' } },
  { roster_position: { position: 'WR', count: 1 } },
  { roster_position: { position: 'TE', count: 1 } },
  { roster_position: { position: 'W/R/T', count: 1 } },
  { roster_position: { position: 'BN', count: 2 } },
  { roster_position: { position: 'IR', count: 1 } },
];

export const statCategories = [
  { stat_id: 1, name: 'Rec', display_name: 'Receptions', sort_order: 1, position_type: 'O', is_only_display_stat: false, value: 1 },
  { stat_id: 2, name: 'Rush Yds', display_name: 'Rushing Yards', sort_order: 2, position_type: 'O', is_only_display_stat: false, value: 0.1 },
  { stat_id: 3, name: 'Fum', display_name: 'Fumbles', sort_order: 3, position_type: 'O', is_only_display_stat: false, value: null },
];

export const leagueSettings = {
  id: 1,
  league_id: 1,
  draft_type: 'snake',
  scoring_type: 'ppr',
  uses_playoff: true,
  uses_faab: false,
  waiver_rule: 'continual',
  roster_positions: rosterPositions,
  stat_categories: statCategories,
} as unknown as LeagueSettings;
