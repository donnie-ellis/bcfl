import { describe, expect, it } from 'vitest';
import { adpUrl, parseAdpRequest } from './adp';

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
