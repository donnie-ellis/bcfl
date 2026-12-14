// ./lib/draftPicks.ts
import { Database } from '@/lib/types/database.types';
import { Player, Team, PickWithPlayerAndTeam } from '@/lib/types/';

// A picks row as Realtime delivers it (no joins), or as /api returns it (joined).
export type PickRow = Database['public']['Tables']['picks']['Row'] & {
  player?: Player | null;
  team?: Team | null;
};

/** Fill a pick's player and team, keeping any the API already joined. */
export function joinPick(pick: PickRow, players: Player[], teams: Team[]): PickWithPlayerAndTeam {
  return {
    ...pick,
    player: pick.player_id ? (pick.player ?? players.find(p => p.id === pick.player_id) ?? null) : null,
    team: pick.team ?? teams.find(t => t.id === pick.team_id) ?? null,
  };
}

/** Replace the pick a Realtime update refers to; unknown picks leave the list unchanged. */
export function applyPickUpdate(
  picks: PickWithPlayerAndTeam[],
  row: PickRow,
  players: Player[],
  teams: Team[]
): PickWithPlayerAndTeam[] {
  if (!picks.some(p => p.id === row.id)) return picks;
  return picks.map(p => (p.id === row.id ? joinPick(row, players, teams) : p));
}

/** Picks made in `next` that weren't made in `previous`, in draft order. */
export function newlyMadePicks<T extends PickRow>(previous: PickRow[], next: T[]): T[] {
  const previouslyPicked = new Set(previous.filter(p => p.is_picked).map(p => p.id));
  return next
    .filter(p => p.is_picked && !previouslyPicked.has(p.id))
    .sort((a, b) => a.total_pick_number - b.total_pick_number);
}
