// ./app/draft/[draftId]/kiosk/page.tsx
'use client'

import React, { useReducer, useCallback, useMemo, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { PlayerWithADP } from '@/lib/types/';
import { PickWithPlayerAndTeam } from '@/lib/types/pick.types';
import RoundSquares from '@/components/RoundSquares';
import { toast } from "sonner";
import { responseErrorMessage } from '@/lib/responseError';
import DraftedPlayers from '@/components/DraftedPlayers';
import DraftHeader from '@/components/DraftHeader';
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import PlayersList from '@/components/PlayersList';
import PlayerDetails from '@/components/PlayerDetails';
import SubmitPickButton from '@/components/SubmitPicksButton';
import useSWR from 'swr';
import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import TeamNeeds from '@/components/TeamNeeds';
import { getTeamLogoUrl, possesiveTitle } from '@/lib/types/team.types';
import TeamBreakdown from '@/components/TeamBreakdown';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useDraftData } from '@/hooks/use-draft-data';
import { useDraftRealtime } from '@/hooks/use-draft-realtime';

// Define the state interface
interface KioskPageState {
  isPickSubmitting: boolean;
  selectedPlayer: PlayerWithADP | null;
}

// Define action types
type KioskPageAction =
  | { type: 'SET_IS_PICK_SUBMITTING'; payload: boolean }
  | { type: 'SET_SELECTED_PLAYER'; payload: PlayerWithADP | null }
  | { type: 'RESET_AFTER_PICK' };

// Initial state
const initialState: KioskPageState = {
  isPickSubmitting: false,
  selectedPlayer: null,
};

// Reducer function
const kioskPageReducer = (state: KioskPageState, action: KioskPageAction): KioskPageState => {
  switch (action.type) {
    case 'SET_IS_PICK_SUBMITTING':
      return { ...state, isPickSubmitting: action.payload };
    case 'SET_SELECTED_PLAYER':
      return { ...state, selectedPlayer: action.payload };
    case 'RESET_AFTER_PICK':
      return {
        ...state,
        selectedPlayer: null,
        isPickSubmitting: false,
      };
    default:
      return state;
  }
};

const fetcher = (url: string) => fetch(url).then(res => res.json());

const KioskPage: React.FC = () => {
  const params = useParams();
  const router = useRouter();
  const draftId = params.draftId as string;

  const [state, dispatch] = useReducer(kioskPageReducer, initialState);

  const { data: me } = useSWR<{ role: string } | null>('/api/me', fetcher);
  const { draft: memoizedDraft, picks, league: leagueData, leagueSettings, teams, players, mutateDraft, mutatePicks } = useDraftData(draftId);

  useEffect(() => {
    if (me && me.role !== 'commissioner') {
      router.push('/dashboard');
    }
  }, [me, router]);

  const currentPick = memoizedDraft?.picks.find(p => !p.is_picked) ?? null;
  const isLoading = !memoizedDraft || !leagueData || !leagueSettings || !teams || !players || !currentPick;

  const notifyPickMade = useCallback((pick: PickWithPlayerAndTeam) => {
    if (pick.player && pick.team) {
      toast.success(
        `${pick.team.name} has made pick #${pick.total_pick_number}`,
        {
          description: `${pick.player.full_name} (${pick.player.team}) - ${pick.player.position}`,
          duration: 5000,
        }
      );
    }
  }, []);

  useDraftRealtime({ draftId, picks, players, teams, mutatePicks, mutateDraft, onPickMade: notifyPickMade });

  const handlePlayerSelect = async (player: PlayerWithADP) => {
    if (player && player === state.selectedPlayer) {
      dispatch({ type: 'SET_SELECTED_PLAYER', payload: null });
    } else {
      dispatch({ type: 'SET_SELECTED_PLAYER', payload: player });
    }
  }

  const handleSubmitPick = async () => {
    dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: true });
    
    if (!currentPick || !memoizedDraft || !state.selectedPlayer) {
      toast.error("Unable to submit pick. Please select a player and try again.");
      dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: false });
      return;
    }

    try {
      const response = await fetch(`/api/db/draft/${draftId}/pick`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          pickId: currentPick.id,
          playerId: state.selectedPlayer.id
        }),
      });
      
      if (!response.ok) {
        toast.error(await responseErrorMessage(response, "Failed to submit pick. Please try again."));
        dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: false });
        return;
      }

      // Refetch the draft too: after the last pick its status becomes
      // completed, which sends the kiosk to the board.
      dispatch({ type: 'RESET_AFTER_PICK' });
      mutatePicks();
      mutateDraft();
    } catch (error) {
      console.error('Error submitting pick:', error);
      toast.error("Failed to submit pick. Please try again.");
      dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: false });
    }
  };

  const currentRound = useMemo(() => {
    if (memoizedDraft && memoizedDraft.current_pick && teams) {
      return Math.ceil(memoizedDraft.current_pick / teams.length);
    }
    return 1;
  }, [memoizedDraft, teams]);

  const draftProgress = useMemo(() => {
    if (memoizedDraft) {
      const pickedCount = memoizedDraft.picks.filter(pick => pick.is_picked).length;
      return (pickedCount / memoizedDraft.total_picks) * 100;
    }
    return 0;
  }, [memoizedDraft]);

  useEffect(() => {
    if (memoizedDraft && memoizedDraft.status === 'completed') {
      router.push(`/draft/${draftId}/board`);
    }
  }, [memoizedDraft, draftId, router]);

  const currentTeam = useMemo(() => {
    if (currentPick && teams) {
      return teams.find(team => team.id === currentPick.team_id);
    }
    return undefined;
  }, [currentPick, teams]);

  const remainingPicks = useMemo(() => {
    if (currentTeam && memoizedDraft) {
      return memoizedDraft.picks.filter(pick => pick.team_id === currentTeam.id && !pick.is_picked).length;
    }
    return 0;
  }, [currentTeam, memoizedDraft]);

  if (isLoading && memoizedDraft?.status === 'completed') {
    return (
      <Alert>
        <AlertTitle>Draft Completed</AlertTitle>
        <AlertDescription>
          The draft has been completed. You will be redirected to the draft board shortly.
        </AlertDescription>
      </Alert>
    );
  } else if (isLoading) {
    return (
      <div role="status" aria-label="Loading draft" className="flex items-center justify-center h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
      </div>
    );
  };

  return (
    <div className="flex flex-col h-screen bg-muted/50">
      {leagueData && memoizedDraft && (
        <DraftHeader league={leagueData} draft={memoizedDraft} />
      )}
      <div className="flex-none w-full">
        <div className="p-4">
          <h2 className="text-2xl font-bold mb-4">Round {currentRound}</h2>
          {memoizedDraft && leagueSettings && teams && (
            <RoundSquares
              draft={memoizedDraft}
              leagueSettings={leagueSettings}
              currentRoundOnly={true}
              isLoading={isLoading}
              teams={teams}
              currentRound={currentRound}
            />
          )}
          <div className="mt-4 flex items-center">
            <Progress value={draftProgress} className="grow mr-4" />
            <span className="text-sm font-medium">
              Pick {memoizedDraft?.current_pick} of {memoizedDraft?.total_picks}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="grow overflow-hidden flex">
        {/* Left Column */}
        <div className="w-1/4 flex flex-col">
          {memoizedDraft && currentPick && (
            <div className="flex-1 min-h-0">
              <DraftedPlayers
                picks={memoizedDraft.picks}
                teamId={currentPick.team_id}
                teamName={teams ? teams.find(team => team.id === currentPick.team_id)?.name : ''}
                currentPick={memoizedDraft.current_pick}
                className="pl-4 h-full"
              />
            </div>
          )}
        </div>

        {/* Center Column */}
        <div className="w-1/2 flex flex-col min-h-0">
          <ScrollArea className="flex-1 p-4">
            <div className="space-y-4">
              {currentPick && leagueSettings && teams && memoizedDraft && currentTeam && (
                <Card className="flex flex-col">
                  <CardHeader>
                    <CardTitle className="flex items-center space-x-4">
                      <Avatar className="h-16 w-16">
                        <AvatarImage src={getTeamLogoUrl(currentTeam)} alt={currentTeam.name} />
                        <AvatarFallback>{currentTeam.name[0]}</AvatarFallback>
                      </Avatar>
                      <div className="grow">
                        <div className="flex justify-between items-center">
                          <h2 className='text-2xl font-bold'>{possesiveTitle(currentTeam.name)} draft summary</h2>
                          <div className="text-right">
                            <p className="text-sm font-semibold">Remaining Picks</p>
                            <p className="text-2xl font-bold">{remainingPicks}</p>
                          </div>
                        </div>
                        <div className='flex space-x-2 text-sm'>
                          {currentTeam.members?.map((member, index) => (
                            <span key={index} className="flex items-center space-x-2">
                              <span>{member.display_name ?? member.email}</span>
                              <Avatar className="h-4 w-4">
                                <AvatarImage src={member.avatar_url as string} alt={member.display_name ?? member.email} />
                                <AvatarFallback>{(member.display_name ?? member.email ?? 'U')[0]}</AvatarFallback>
                              </Avatar>
                            </span>
                          ))}
                        </div>
                      </div>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <TeamNeeds
                      draft={memoizedDraft}
                      teamId={currentTeam.id}
                      leagueSettings={leagueSettings}
                      teams={teams}
                    />
                    <TeamBreakdown
                      leagueSettings={leagueSettings}
                      draft={memoizedDraft}
                      teamId={currentTeam.id}
                      teams={teams}
                      />
                  </CardContent>
                </Card>
              )}
              {!state.selectedPlayer && (
                <div className="p-4">
                  <h2 className="text-2xl font-semibold mb-6 text-right">
                    <span>Select a player to proceed</span>
                    <span className="text-primary ml-4">→</span>
                  </h2>
                </div>
              )}
            </div>
          </ScrollArea>
        </div>

        {/* Right Column */}
        <div className="w-1/4 pr-2 flex flex-col">
          {memoizedDraft && (
            <div className="flex-1 min-h-0">
              <PlayersList
                draftId={draftId}
                onPlayerSelect={handlePlayerSelect}
                draft={memoizedDraft}
                selectedPlayer={state.selectedPlayer}
                className="h-full"
              />
            </div>
          )}
        </div>
      </div>

      {/* Centered confirmation overlay: click the backdrop or the player card again to deselect. */}
      <div
        className={`fixed inset-0 z-[60] flex items-center justify-center bg-background/80 p-8 backdrop-blur-sm transition-opacity duration-300 ${
          state.selectedPlayer ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        onClick={() => state.selectedPlayer && handlePlayerSelect(state.selectedPlayer)}
      >
        <div
          className={`w-full max-w-xl space-y-6 transition-transform duration-300 ${
            state.selectedPlayer ? 'scale-100' : 'scale-95'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <h2 className="text-2xl font-semibold text-center">
            Ready to draft {state.selectedPlayer?.full_name}?
          </h2>
          <div
            className="cursor-pointer"
            onClick={() => state.selectedPlayer && handlePlayerSelect(state.selectedPlayer)}
          >
            <PlayerDetails player={state.selectedPlayer} />
          </div>
          <SubmitPickButton
            isCurrentUserPick={true}
            selectedPlayer={state.selectedPlayer}
            currentPick={currentPick}
            onSubmitPick={handleSubmitPick}
            isPickSubmitting={state.isPickSubmitting}
            className="scale-95 hover:scale-100 transition-transform duration-300 ease-in-out"
          />
        </div>
      </div>
    </div>
  );
};

export default KioskPage;