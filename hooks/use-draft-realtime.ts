// ./hooks/use-draft-realtime.ts
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { KeyedMutator } from 'swr';
import { createClient } from '@/lib/supabase/client';
import { Draft, Pick, Player, Team, PickWithPlayerAndTeam } from '@/lib/types/';
import { applyPickUpdate, joinPick, newlyMadePicks, PickRow } from '@/lib/draftPicks';

interface DraftRealtimeOptions {
  draftId: string;
  picks: Pick[] | undefined;
  players: Player[] | undefined;
  teams: Team[] | undefined;
  mutatePicks: KeyedMutator<Pick[]>;
  mutateDraft: KeyedMutator<Draft>;
  onPickMade: (pick: PickWithPlayerAndTeam) => void;
}

/**
 * Keep the draft and picks caches live from Realtime, patching them from the
 * payload instead of refetching, and announce each newly made pick once.
 */
export function useDraftRealtime({ draftId, picks, players, teams, mutatePicks, mutateDraft, onPickMade }: DraftRealtimeOptions) {
  const supabase = useMemo(() => createClient(), []);

  // The channel lives for the whole page; read the latest data through a ref
  // so new picks or a new callback don't tear it down and resubscribe.
  const latest = useRef({ picks, players, teams, onPickMade });
  useEffect(() => {
    latest.current = { picks, players, teams, onPickMade };
  }, [picks, players, teams, onPickMade]);

  useEffect(() => {
    if (!draftId) return;

    const channel = supabase
      .channel(`draft_${draftId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'picks',
        filter: `draft_id=eq.${draftId}`
      }, (payload) => {
        const row = payload.new as PickRow;
        const { picks: current = [], players: allPlayers = [], teams: allTeams = [], onPickMade: notify } = latest.current;

        if (newlyMadePicks(current, [row]).length > 0) {
          notify(joinPick(row, allPlayers, allTeams));
        }
        mutatePicks(prev => prev && applyPickUpdate(prev, row, allPlayers, allTeams), { revalidate: false });
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'drafts',
        filter: `id=eq.${draftId}`
      }, (payload) => {
        mutateDraft(prev => prev && { ...prev, ...(payload.new as Partial<Draft>) }, { revalidate: false });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('Subscribed to draft updates');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('Error subscribing to draft updates:', status);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, draftId, mutatePicks, mutateDraft]);

  const refresh = useCallback(async () => {
    try {
      const [latestDraft, latestPicks]: [Draft, Pick[]] = await Promise.all([
        fetch(`/api/db/draft/${draftId}`).then(res => res.json()),
        fetch(`/api/db/draft/${draftId}/picks`).then(res => res.json())
      ]);

      const { picks: current = [], players: allPlayers = [], teams: allTeams = [], onPickMade: notify } = latest.current;
      newlyMadePicks(current, latestPicks).forEach(pick => notify(joinPick(pick, allPlayers, allTeams)));

      mutateDraft(latestDraft, { revalidate: false });
      mutatePicks(latestPicks, { revalidate: false });
    } catch (error) {
      console.error('Error refreshing picks:', error);
    }
  }, [draftId, mutateDraft, mutatePicks]);

  // Mobile browsers suspend the realtime websocket while the tab is
  // backgrounded or the screen is locked, so picks made during that window
  // never arrive as events. Reconcile against the server whenever the tab
  // becomes visible/focused again so those picks still get announced.
  useEffect(() => {
    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        refresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', refresh);

    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
}
