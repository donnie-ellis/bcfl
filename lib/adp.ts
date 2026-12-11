// ./lib/adp.ts

const MIN_TEAMS = 1;
const MAX_TEAMS = 32;

// The only scoring types the app sends (see CreateDraftDialog and DraftHeader).
export type AdpScoringType = 'standard' | 'ppr';

export interface AdpRequest {
  scoringType: AdpScoringType;
  numTeams: number;
}

// Returns a string constant rather than `value` itself, so nothing from the
// request body is copied into the upstream URL path.
function toScoringType(value: unknown): AdpScoringType | null {
  switch (value) {
    case 'standard':
      return 'standard';
    case 'ppr':
      return 'ppr';
    default:
      return null;
  }
}

/**
 * The ADP import options from a request body, or null if either is missing or
 * invalid. They end up in the upstream URL, so only known values get through.
 */
export function parseAdpRequest(body: unknown): AdpRequest | null {
  if (!body || typeof body !== 'object') return null;

  const { scoringType: rawScoringType, numTeams } = body as Record<string, unknown>;
  const scoringType = toScoringType(rawScoringType);
  if (!scoringType) return null;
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
