import { describe, expect, it } from 'vitest';
import { adpUrl, parseAdpRequest, playerNameFilter } from './adp';

describe('parseAdpRequest', () => {
  it.each([
    [{ scoringType: 'standard', numTeams: 1 }],
    [{ scoringType: 'ppr', numTeams: 12 }],
    [{ scoringType: 'ppr', numTeams: 32 }],
  ])('accepts %j', body => {
    expect(parseAdpRequest(body)).toEqual(body);
  });

  it('ignores extra fields', () => {
    expect(parseAdpRequest({ leagueId: 1, scoringType: 'ppr', numTeams: 10 })).toEqual({ scoringType: 'ppr', numTeams: 10 });
  });

  it.each([
    ['a null body', null],
    ['a non-object body', 'ppr'],
    ['a missing scoringType', { numTeams: 10 }],
    ['an unknown scoringType', { scoringType: 'half-ppr', numTeams: 10 }],
    ['a path in scoringType', { scoringType: '../../admin', numTeams: 10 }],
    ['a query in scoringType', { scoringType: 'ppr?teams=1#', numTeams: 10 }],
    ['a missing numTeams', { scoringType: 'ppr' }],
    ['a string numTeams', { scoringType: 'ppr', numTeams: '10' }],
    ['a fractional numTeams', { scoringType: 'ppr', numTeams: 10.5 }],
    ['zero teams', { scoringType: 'ppr', numTeams: 0 }],
    ['more than 32 teams', { scoringType: 'ppr', numTeams: 33 }],
  ])('rejects %s', (_, body) => {
    expect(parseAdpRequest(body)).toBeNull();
  });
});

describe('adpUrl', () => {
  it('builds the fantasyfootballcalculator ADP URL', () => {
    expect(adpUrl({ scoringType: 'ppr', numTeams: 10 }, 2026)).toBe(
      'https://fantasyfootballcalculator.com/api/v1/adp/ppr?teams=10&year=2026&position=all',
    );
  });
});

describe('playerNameFilter', () => {
  it('matches the full name, first word and last word', () => {
    expect(playerNameFilter('Josh Allen')).toBe(
      'full_name.ilike."%Josh Allen%",first_name.ilike."%Josh%",last_name.ilike."%Allen%"',
    );
  });

  it('quotes PostgREST reserved characters so they stay part of the value', () => {
    expect(playerNameFilter('Odell Beckham Jr.')).toBe(
      'full_name.ilike."%Odell Beckham Jr.%",first_name.ilike."%Odell%",last_name.ilike."%Jr.%"',
    );
    expect(playerNameFilter('A,B (C):D')).toBe(
      'full_name.ilike."%A,B (C):D%",first_name.ilike."%A,B%",last_name.ilike."%(C):D%"',
    );
  });

  it('escapes double quotes and backslashes for PostgREST', () => {
    expect(playerNameFilter('Say "Hi"')).toBe(
      String.raw`full_name.ilike."%Say \"Hi\"%",first_name.ilike."%Say%",last_name.ilike."%\"Hi\"%"`,
    );
    // LIKE sees `back\\slash` (a literal backslash); PostgREST needs each of those escaped again.
    expect(playerNameFilter(String.raw`back\slash`)).toBe(
      String.raw`full_name.ilike."%back\\\\slash%",first_name.ilike."%back\\\\slash%",last_name.ilike."%back\\\\slash%"`,
    );
  });

  it('escapes ilike wildcards so they match literally', () => {
    expect(playerNameFilter('50%_off')).toBe(
      String.raw`full_name.ilike."%50\\%\\_off%",first_name.ilike."%50\\%\\_off%",last_name.ilike."%50\\%\\_off%"`,
    );
  });
});
