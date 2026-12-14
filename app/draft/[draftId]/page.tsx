// ./app/draft/[draftId]/page.tsx
'use client'

import React, { useReducer, useEffect, useCallback } from 'react';
import { unstable_batchedUpdates } from 'react-dom';
import { useParams } from 'next/navigation';
import PlayersList from '@/components/PlayersList';
import DraftedPlayers from '@/components/DraftedPlayers';
import DraftStatus from '@/components/DraftStatus';
import PlayerDetails from '@/components/PlayerDetails';
import { Player, Team, PlayerWithADP, EnhancedPlayerWithADP } from '@/lib/types/';
import { PickWithPlayerAndTeam } from '@/lib/types/pick.types';
import SubmitPickButton from '@/components/SubmitPicksButton';
import { toast } from "sonner";
import { responseErrorMessage } from '@/lib/responseError';
import DraftHeader from '@/components/DraftHeader';
import useSWR from 'swr';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Loader2, Menu, Plus } from "lucide-react";
import TeamNeeds from '@/components/TeamNeeds';
import DraftQueue from '@/components/DraftQueue';
import { useDraftData } from '@/hooks/use-draft-data';
import { useDraftRealtime } from '@/hooks/use-draft-realtime';

// Union type for all possible player types in the queue
type QueuePlayer = Player | PlayerWithADP | EnhancedPlayerWithADP;

// Define the state interface
interface DraftPageState {
  selectedPlayer: PlayerWithADP | null;
  isPickSubmitting: boolean;
  activeTab: string;
  isSheetOpen: boolean;
  queue: QueuePlayer[];
}

// Define action types
type DraftPageAction =
  | { type: 'SET_SELECTED_PLAYER'; payload: PlayerWithADP | null }
  | { type: 'SET_IS_PICK_SUBMITTING'; payload: boolean }
  | { type: 'SET_ACTIVE_TAB'; payload: string }
  | { type: 'SET_IS_SHEET_OPEN'; payload: boolean }
  | { type: 'SET_QUEUE'; payload: QueuePlayer[] }
  | { type: 'ADD_TO_QUEUE'; payload: QueuePlayer }
  | { type: 'RESET_AFTER_PICK' }
  | { type: 'REMOVE_DRAFTED_FROM_QUEUE'; payload: number | string };

// Initial state
const initialState: DraftPageState = {
  selectedPlayer: null,
  isPickSubmitting: false,
  activeTab: "draft",
  isSheetOpen: false,
  queue: [],
};

// Reducer function
const draftPageReducer = (state: DraftPageState, action: DraftPageAction): DraftPageState => {
  switch (action.type) {
    case 'SET_SELECTED_PLAYER':
      return { ...state, selectedPlayer: action.payload };
    case 'SET_IS_PICK_SUBMITTING':
      return { ...state, isPickSubmitting: action.payload };
    case 'SET_ACTIVE_TAB':
      return { ...state, activeTab: action.payload };
    case 'SET_IS_SHEET_OPEN':
      return { ...state, isSheetOpen: action.payload };
    case 'SET_QUEUE':
      return { ...state, queue: action.payload };
    case 'ADD_TO_QUEUE':
      if (state.queue.find(p => p.id === action.payload.id)) {
        return state;
      }
      return { ...state, queue: [...state.queue, action.payload] };
    case 'RESET_AFTER_PICK':
      return {
        ...state,
        selectedPlayer: null,
        isPickSubmitting: false,
      };
    case 'REMOVE_DRAFTED_FROM_QUEUE':
      return {
        ...state,
        queue: state.queue.filter(p => p.id !== action.payload)
      };
    default:
      return state;
  }
};

const fetcher = (url: string) => fetch(url).then((res) => res.json());

const DraftPage: React.FC = () => {
  const params = useParams();
  const draftId = params.draftId as string;

  const [state, dispatch] = useReducer(draftPageReducer, initialState);

  const { draft, picks, league: leagueData, leagueSettings, teams, players, mutateDraft, mutatePicks } = useDraftData(draftId);
  const { data: team } = useSWR<Team | null>(`/api/me/team`, fetcher);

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

  const currentPick = draft?.picks.find(p => !p.is_picked) ?? null;

  // Drop players from the queue once anyone drafts them.
  useEffect(() => {
    draft?.picks
      .filter(pick => pick.is_picked && pick.player_id)
      .forEach(pick => dispatch({ type: 'REMOVE_DRAFTED_FROM_QUEUE', payload: pick.player_id as number }));
  }, [draft?.picks]);

  const handlePlayerSelect = useCallback((player: PlayerWithADP) => {
    unstable_batchedUpdates(() => {
      dispatch({ type: 'SET_SELECTED_PLAYER', payload: player });
      dispatch({ type: 'SET_IS_SHEET_OPEN', payload: true });
    });
  }, []);

  const handlePlayerSelectMd = async (player: PlayerWithADP) => {
    if (player && player === state.selectedPlayer) {
      dispatch({ type: 'SET_SELECTED_PLAYER', payload: null });
    } else {
      dispatch({ type: 'SET_SELECTED_PLAYER', payload: player });
    }
  }

  const isCurrentUserPick = currentPick?.team_id === team?.id;

  const handleSubmitPick = async () => {
    dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: true });
    
    if (!state.selectedPlayer || !currentPick || !draft) {
      toast.error("Unable to submit pick. Please try again.");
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
          playerId: state.selectedPlayer.id,
        }),
      });

      if (!response.ok) {
        toast.error(await responseErrorMessage(response, "Failed to submit pick. Please try again."));
        dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: false });
        return;
      }

      dispatch({ type: 'RESET_AFTER_PICK' });
      // The draft row changes too (current pick, and status after the last pick).
      mutatePicks();
      mutateDraft();
    } catch (error) {
      console.error('Error submitting pick:', error);
      toast.error("Failed to submit pick. Please try again.");
      dispatch({ type: 'SET_IS_PICK_SUBMITTING', payload: false });
    }
  };

  const addToQueue = (player: QueuePlayer) => {
    if (!state.queue.find(p => p.id === player.id)) {
      toast.success(`${player.full_name} has been added to your queue.`);
      dispatch({ type: 'ADD_TO_QUEUE', payload: player });
    }
  };

  const queueActions = {
    setQueue: (updater: QueuePlayer[] | ((prev: QueuePlayer[]) => QueuePlayer[])) => {
      if (typeof updater === 'function') {
        const newQueue = updater(state.queue);
        dispatch({ type: 'SET_QUEUE', payload: newQueue });
      } else {
        dispatch({ type: 'SET_QUEUE', payload: updater });
      }
    }
  };

  const isTeamLoaded = team !== undefined;

  if (!draft || !leagueData || !leagueSettings || !teams || !isTeamLoaded || !players) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
      </div>
    );
  }

  if (!team) {
    return (
      <div className="flex flex-col items-center justify-center h-screen gap-2 text-center px-4">
        <p className="text-lg font-semibold">You don&apos;t have a team in this league.</p>
        <p className="text-muted-foreground">Ask your commissioner to assign you to a team, or view the draft board instead.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen">
      <DraftHeader league={leagueData} draft={draft} />
      <div className="grow overflow-hidden flex flex-col md:flex-row">
        {/* Desktop View */}
        <div className="hidden md:flex w-full h-[calc(100vh-64px)]">

          {/* Left Column */}
          <div className="w-1/4 overflow-hidden flex flex-col">
            <PlayersList
              draftId={draftId}
              onPlayerSelect={handlePlayerSelectMd}
              draft={draft}
              selectedPlayer={state.selectedPlayer}
              className="md:bg-linear-to-l from-background to-muted/50"
              onAddToQueue={addToQueue}
            />
          </div>

          {/* Middle Column */}
          <div className="w-1/2 h-full overflow-hidden flex flex-col">
            <ScrollArea className="grow">
              <div className="p-4 space-y-4">
                <DraftStatus
                  draft={draft}
                  leagueSettings={leagueSettings}
                  teams={teams}
                  team={team}
                />
              </div>
              <div className="p-4">
                <h2 className="text-2xl font-semibold mb-6">
                  {!state.selectedPlayer 
                    ? 
                    <>
                      <span className="text-primary mr-4">←</span> <span>Select a Player</span>
                    </>
                    : `Do you want to draft ${state.selectedPlayer.full_name}?`}
                </h2>
                <div className={`flex columns-2 gap-6 transition-all duration-500 ${state.selectedPlayer ? "translate-y-0 opacity-100" : "translate-y-full opacity-0"} overflow-hidden`}>
                  <SubmitPickButton
                    isCurrentUserPick={isCurrentUserPick}
                    selectedPlayer={state.selectedPlayer}
                    currentPick={currentPick}
                    onSubmitPick={handleSubmitPick}
                    isPickSubmitting={state.isPickSubmitting}
                    className="scale-95 hover:scale-100 transition-transform duration-300 ease-in-out"
                  />
                  <PlayerDetails
                    player={state.selectedPlayer}
                  />
                </div>
              </div>
              <DraftQueue
                queue={state.queue}
                setQueue={queueActions.setQueue}
                managerId={team?.id?.toString()}
                onPlayerClick={(player) => dispatch({ type: 'SET_SELECTED_PLAYER', payload: player })}
              />
            </ScrollArea>
          </div>

          {/* Right Column */}
          <div className="w-1/4 overflow-hidden flex flex-col">
            <div className="flex-shrink-0">
              <TeamNeeds
                teamId={team?.id}
                leagueSettings={leagueSettings}
                draft={draft}
                teams={teams}
              />
            </div>
            <div className="flex-1 min-h-0">
              <DraftedPlayers
                picks={draft.picks}
                teamId={team.id}
                teamName={team.name}
                currentPick={draft.current_pick}
                className="md:bg-linear-to-r from-background to-muted/50 h-full"
              />
            </div>
          </div>
        </div>

        {/* Small screen layout */}
        <div className="md:hidden flex flex-col h-full">
          <Tabs value={state.activeTab} onValueChange={(tab) => dispatch({ type: 'SET_ACTIVE_TAB', payload: tab })} className="flex flex-col h-full">
            <TabsList className="grid w-full grid-cols-3 shrink-0">
              <TabsTrigger value="players">Players</TabsTrigger>
              <TabsTrigger value="draft">Draft</TabsTrigger>
              <TabsTrigger value="team">My Team</TabsTrigger>
            </TabsList>
            <TabsContent value="players" className="grow overflow-hidden">
              <PlayersList
                draftId={draftId}
                onPlayerSelect={handlePlayerSelect}
                draft={draft}
                selectedPlayer={state.selectedPlayer}
                onAddToQueue={addToQueue}
              />
            </TabsContent>
            <TabsContent value="draft" className="grow overflow-hidden">
              <ScrollArea className="h-full">
                <div className="p-4 space-y-4">
                  <DraftStatus
                    draft={draft}
                    leagueSettings={leagueSettings}
                    teams={teams}
                    team={team}
                  />
                </div>
              </ScrollArea>
            </TabsContent>
            <TabsContent value="team" className="grow overflow-hidden">
              <TeamNeeds
                teamId={team?.id}
                leagueSettings={leagueSettings}
                draft={draft}
                teams={teams}
              />
              <ScrollArea className="h-full">
                <div className="p-4">
                  <DraftedPlayers
                    picks={draft.picks}
                    teamId={team.id}
                    teamName={team.name}
                    currentPick={draft.current_pick}
                  />
                </div>
              </ScrollArea>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* Sheet for small screens */}
      <Sheet open={state.isSheetOpen} onOpenChange={(open) => dispatch({ type: 'SET_IS_SHEET_OPEN', payload: open })}>
        <SheetContent side="bottom" className="h-[50vh] flex flex-col md:hidden">
          <SheetHeader>
            <SheetTitle>Make your pick</SheetTitle>
          </SheetHeader>
          <ScrollArea className="grow">
            <div className="p-4 space-y-4">
              <SubmitPickButton
                isCurrentUserPick={isCurrentUserPick}
                selectedPlayer={state.selectedPlayer}
                currentPick={currentPick}
                onSubmitPick={handleSubmitPick}
                isPickSubmitting={state.isPickSubmitting}
              />
              {state.selectedPlayer ?
                <PlayerDetails
                  player={state.selectedPlayer}
                />
                :
                <div>
                  <h1>No player selected</h1>
                  <Button
                    onClick={() => { 
                      unstable_batchedUpdates(() => {
                        dispatch({ type: 'SET_ACTIVE_TAB', payload: "players" });
                        dispatch({ type: 'SET_IS_SHEET_OPEN', payload: false });
                      });
                    }}
                    variant="outline"
                    className='flex items-center justify-center w-full h-12'
                  >
                    Click to choose a player
                  </Button>
                </div>
              }
            </div>
            <div>
            <DraftQueue
                queue={state.queue}
                setQueue={queueActions.setQueue}
                managerId={team?.id?.toString()}
                onPlayerClick={(player) => dispatch({ type: 'SET_SELECTED_PLAYER', payload: player })}
              />
            </div>
          </ScrollArea>
        </SheetContent>

        {/* Floating action button for small screens */}
        <SheetTrigger asChild>
          <Button
            size="icon"
            className={`fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] h-14 w-14 rounded-full shadow-lg md:hidden ${isCurrentUserPick ? 'animate-pulse ring-4 ring-success' : 'opacity-60 transition-opacity duration-300'}`}
          >
            <Plus className="h-8 w-8" />
          </Button>
        </SheetTrigger>
      </Sheet>
    </div>
  );
};

export default DraftPage;