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

/**
 * A PostgREST filter value for an ilike "contains `text`" match. ilike
 * wildcards in `text` are escaped so they match literally, then the value is
 * double-quoted so PostgREST reserved characters (`,.:()`) stay part of it.
 * PostgREST also reads `*` as a wildcard and has no escape for it.
 */
function containsFilterValue(text: string): string {
  const likePattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  return `"${likePattern.replace(/[\\"]/g, '\\$&')}"`;
}

/**
 * The `.or()` filter for players whose full name contains an ADP player's
 * name, or whose first or last name contains its first or last word. ADP names
 * come from an external API, so every value is escaped.
 */
export function playerNameFilter(name: string): string {
  const words = name.split(' ');
  const firstWord = words[0];
  const lastWord = words[words.length - 1];
  return [
    `full_name.ilike.${containsFilterValue(name)}`,
    `first_name.ilike.${containsFilterValue(firstWord)}`,
    `last_name.ilike.${containsFilterValue(lastWord)}`,
  ].join(',');
}
