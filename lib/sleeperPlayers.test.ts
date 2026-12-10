import { describe, expect, it, vi } from 'vitest';
import { fetchAllSleeperPlayers, mapSleeperPlayerToInsert } from './sleeperPlayers';

describe('mapSleeperPlayerToInsert', () => {
  it('maps every Sleeper field and builds the headshot URL', () => {
    const row = mapSleeperPlayerToInsert({
      player_id: '4046',
      first_name: 'Patrick',
      last_name: 'Mahomes',
      full_name: 'Patrick Mahomes',
      position: 'QB',
      fantasy_positions: ['QB'],
      team: 'KC',
      status: 'Active',
      injury_status: null,
      number: 15,
      age: 31,
      years_exp: 9,
      college: 'Texas Tech',
      height: '74',
      weight: '225',
      active: true,
      search_rank: 3,
    });

    expect(row).toEqual({
      sleeper_id: '4046',
      first_name: 'Patrick',
      last_name: 'Mahomes',
      full_name: 'Patrick Mahomes',
      position: 'QB',
      fantasy_positions: ['QB'],
      team: 'KC',
      status: 'Active',
      injury_status: null,
      number: 15,
      age: 31,
      years_exp: 9,
      college: 'Texas Tech',
      height: '74',
      weight: '225',
      active: true,
      search_rank: 3,
      headshot_url: 'https://sleepercdn.com/content/nfl/players/4046.jpg',
    });
  });

  it('derives full_name from first/last when Sleeper omits it, and nulls missing fields', () => {
    const row = mapSleeperPlayerToInsert({ player_id: 'KC', first_name: 'Kansas City', last_name: 'Chiefs' });
    expect(row.full_name).toBe('Kansas City Chiefs');
    expect(row.position).toBeNull();
    expect(row.active).toBeNull();
  });

  it('leaves full_name null when there is no name at all', () => {
    expect(mapSleeperPlayerToInsert({ player_id: '1' }).full_name).toBeNull();
  });
});

describe('fetchAllSleeperPlayers', () => {
  it('keeps only active players at fantasy positions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      a: { player_id: 'a', position: 'RB', active: true },
      b: { player_id: 'b', position: 'OL', active: true },
      c: { player_id: 'c', position: 'WR', active: false },
      d: { player_id: 'd', position: null, active: true },
      e: { player_id: 'e', position: 'DEF', active: true },
    }))));

    const players = await fetchAllSleeperPlayers();

    expect(fetch).toHaveBeenCalledWith('https://api.sleeper.app/v1/players/nfl');
    expect(players.map(p => p.sleeper_id)).toEqual(['a', 'e']);
  });

  it('throws when Sleeper responds with an error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 503, statusText: 'Service Unavailable' })));
    await expect(fetchAllSleeperPlayers()).rejects.toThrow('Failed to fetch Sleeper players: Service Unavailable');
  });
});
