// ./lib/adp.ts

// The only scoring types the app sends (see CreateDraftDialog and DraftHeader).
const SCORING_TYPES = ['standard', 'ppr'] as const;
const MIN_TEAMS = 1;
const MAX_TEAMS = 32;

export type AdpScoringType = (typeof SCORING_TYPES)[number];

export interface AdpRequest {
  scoringType: AdpScoringType;
  numTeams: number;
}

function isScoringType(value: unknown): value is AdpScoringType {
  return SCORING_TYPES.some(type => type === value);
}

/**
 * The ADP import options from a request body, or null if either is missing or
 * invalid. They end up in the upstream URL, so only known values get through.
 */
export function parseAdpRequest(body: unknown): AdpRequest | null {
  if (!body || typeof body !== 'object') return null;

  const { scoringType, numTeams } = body as Record<string, unknown>;
  if (!isScoringType(scoringType)) return null;
  if (typeof numTeams !== 'number' || !Number.isInteger(numTeams)) return null;
  if (numTeams < MIN_TEAMS || numTeams > MAX_TEAMS) return null;

  return { scoringType, numTeams };
}

/** The fantasyfootballcalculator ADP API URL for these options and season. */
export function adpUrl({ scoringType, numTeams }: AdpRequest, year: number): string {
  const url = new URL(`https://fantasyfootballcalculator.com/api/v1/adp/${scoringType}`);
  url.searchParams.set('teams', String(numTeams));
  url.searchParams.set('year', String(year));
  url.searchParams.set('position', 'all');
  return url.toString();
}
