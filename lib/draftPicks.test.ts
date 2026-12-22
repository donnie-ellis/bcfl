import { describe, expect, it } from 'vitest';
import { applyPickUpdate, joinPick, newlyMadePicks } from './draftPicks';
import { picks, players, teams } from '@/test/fixtures';

// A pick as Realtime sends it: the raw row, without player/team joins.
const row = (pick: ReturnType<typeof picks>[number]) => {
  const { player: _player, team: _team, ...rest } = pick;
  return rest;
};

describe('joinPick', () => {
  it('looks up the player and team for a raw row', () => {
    const joined = joinPick(row(picks(2)[1]), players, teams);
    expect(joined.player?.full_name).toBe('Bijan Robinson');
    expect(joined.team?.name).toBe('Bob United');
  });

  it('keeps joins the API already made', () => {
    const pick = picks(1)[0];
    expect(joinPick(pick, [], [])).toMatchObject({ player: pick.player, team: pick.team });
  });

  it('has no player for an open pick, and no team for an unknown one', () => {
    const joined = joinPick({ ...row(picks(0)[0]), team_id: 99 }, players, teams);
    expect(joined.player).toBeNull();
    expect(joined.team).toBeNull();
  });
});

describe('applyPickUpdate', () => {
  const current = picks(2);

  it('fills a newly made pick', () => {
    const updated = applyPickUpdate(current, row(picks(3)[2]), players, teams);
    expect(updated[2]).toMatchObject({ is_picked: true, player: { full_name: 'Justin Jefferson' } });
    expect(updated[0]).toBe(current[0]);
  });

  it('clears a deleted pick', () => {
    const deleted = { ...row(current[1]), player_id: null, is_picked: false };
    expect(applyPickUpdate(current, deleted, players, teams)[1]).toMatchObject({ is_picked: false, player: null });
  });

  it('applies a keeper change', () => {
    const keeper = { ...row(current[0]), is_keeper: true };
    expect(applyPickUpdate(current, keeper, players, teams)[0]).toMatchObject({ is_keeper: true, player: { full_name: 'Josh Allen' } });
  });

  it('ignores a pick that is not in the list', () => {
    expect(applyPickUpdate(current, { ...row(current[0]), id: 999 }, players, teams)).toBe(current);
  });
});

describe('newlyMadePicks', () => {
  it('returns picks made since the previous list, in draft order', () => {
    const next = picks(4).reverse();
    expect(newlyMadePicks(picks(1), next).map(p => p.total_pick_number)).toEqual([2, 3, 4]);
  });

  it('is empty when nothing new was picked', () => {
    expect(newlyMadePicks(picks(3), picks(3))).toEqual([]);
  });
});
