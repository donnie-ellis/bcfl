import { describe, expect, it } from 'vitest';
import { isDraftOrder, parseDraftOrder } from './draft.types';
import { parseLeagueSettings, parseRosterPositions, parseStatCategories } from './league-settings.types';
import { isCommissioner } from './manager.types';
import { formatStatus } from './player.types';
import { getTeamLogoUrl, possesiveTitle, sizedTitle } from './team.types';

const qb = { roster_position: { position: 'QB', count: 1 } };
const rec = {
  stat_id: 11, name: 'Rec', display_name: 'Receptions', sort_order: 1,
  position_type: 'O', is_only_display_stat: false, value: 1,
};

describe('league settings parsers', () => {
  it('keeps only well-formed roster positions', () => {
    expect(parseRosterPositions([qb, { roster_position: { position: 'RB' } }, 'junk', null])).toEqual([qb]);
    expect(parseRosterPositions({ not: 'an array' })).toEqual([]);
  });

  it('keeps only well-formed stat categories', () => {
    expect(parseStatCategories([rec, { name: 'Rec' }, 3])).toEqual([rec]);
    expect(parseStatCategories(null)).toEqual([]);
  });

  it('parses both JSON columns of a settings row', () => {
    const parsed = parseLeagueSettings({ id: 1, roster_positions: [qb], stat_categories: [rec] } as never);
    expect(parsed.roster_positions).toEqual([qb]);
    expect(parsed.stat_categories).toEqual([rec]);
  });
});

describe('draft order', () => {
  it('accepts an object of numbers only', () => {
    expect(isDraftOrder({ 1: 2, 3: 1 })).toBe(true);
    expect(isDraftOrder({ 1: 'a' })).toBe(false);
    expect(isDraftOrder(null)).toBe(false);
    expect(parseDraftOrder({ 5: 1 })).toEqual({ 5: 1 });
    expect(parseDraftOrder('nope')).toBeNull();
  });
});

describe('formatStatus', () => {
  it.each([
    [null, 'Active'],
    ['', 'Active'],
    ['Questionable', 'Questionable'],
    ['Doubtful', 'Doubtful'],
    ['Out', 'Out'],
    ['IR', 'Injured Reserve'],
    ['PUP', 'Physically Unable to Perform'],
    ['Sus', 'Suspended'],
    ['Inactive', 'Inactive'],
  ])('%s -> %s', (status, label) => {
    expect(formatStatus(status)).toBe(label);
  });
});

describe('team helpers', () => {
  it('builds possessive titles', () => {
    expect(possesiveTitle('Bills')).toBe("Bills'");
    expect(possesiveTitle('Alice')).toBe("Alice's");
  });

  it('truncates long names and trims short ones', () => {
    expect(sizedTitle('  Short  ')).toBe('Short');
    expect(sizedTitle('A Very Long Team Name')).toBe('A Very Long ...');
  });

  it('falls back to an empty logo URL', () => {
    expect(getTeamLogoUrl({ logo_url: 'x.png' })).toBe('x.png');
    expect(getTeamLogoUrl({ logo_url: null })).toBe('');
    expect(getTeamLogoUrl(undefined)).toBe('');
  });
});

describe('isCommissioner (profile helper)', () => {
  it('checks the role', () => {
    expect(isCommissioner({ role: 'commissioner' })).toBe(true);
    expect(isCommissioner({ role: 'manager' })).toBe(false);
    expect(isCommissioner(null)).toBe(false);
  });
});
