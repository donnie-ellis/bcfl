// ./hooks/use-draft-data.ts
import { useMemo } from 'react';
import useSWR from 'swr';
import { Draft, League, LeagueSettings, Pick, Player, Team } from '@/lib/types/';
import { joinPick } from '@/lib/draftPicks';

const fetcher = (url: string) => fetch(url).then((res) => res.json());

/** Everything the draft views read, with picks joined to their player and team. */
export function useDraftData(draftId: string) {
  const { data: draftData, mutate: mutateDraft } = useSWR<Draft>(`/api/db/draft/${draftId}`, fetcher);
  // Picks only need the draft id, so they load alongside the draft rather than after it.
  const { data: picksData, mutate: mutatePicks } = useSWR<Pick[]>(`/api/db/draft/${draftId}/picks`, fetcher);

  const leagueId = draftData?.league_id;
  const { data: league } = useSWR<League>(leagueId ? `/api/db/league/${leagueId}` : null, fetcher);
  const { data: leagueSettings } = useSWR<LeagueSettings>(leagueId ? `/api/db/league/${leagueId}/settings` : null, fetcher);
  const { data: teams } = useSWR<Team[]>(leagueId ? `/api/db/league/${leagueId}/teams` : null, fetcher);
  const { data: players } = useSWR<Player[]>(
    leagueId ? `/api/db/league/${leagueId}/players` : null,
    fetcher,
    { revalidateOnFocus: false, revalidateOnReconnect: false, dedupingInterval: 300000 }
  );

  const draft = useMemo<Draft | undefined>(() => {
    if (!draftData || !picksData || !players || !teams) return undefined;
    const picks = picksData.map(pick => joinPick(pick, players, teams));
    // The first open pick is the source of truth for whose turn it is.
    const nextOpenPick = picks.find(p => !p.is_picked);
    return { ...draftData, current_pick: nextOpenPick?.total_pick_number ?? draftData.current_pick, picks };
  }, [draftData, picksData, players, teams]);

  return { draft, picks: picksData, league, leagueSettings, teams, players, mutateDraft, mutatePicks };
}
