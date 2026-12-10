// Player browsing: filters, the virtualized list, and the draft queue.
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { screen, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PlayerFilters from './PlayerFilters';
import PlayersList from './PlayersList';
import DraftQueue from './DraftQueue';
import { draft, players } from '@/test/fixtures';
import { mockFetch } from '@/test/http';
import { renderWithSWR, setMobile } from '@/test/ui';

let dragEnd: ((result: unknown) => void) | undefined;
vi.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({ children, onDragEnd }: { children: React.ReactNode; onDragEnd: (r: unknown) => void }) => {
    dragEnd = onDragEnd;
    return <>{children}</>;
  },
  Droppable: ({ children }: { children: (p: object, s: object) => React.ReactNode }) =>
    <>{children({ droppableProps: {}, innerRef: () => {}, placeholder: null }, { isDraggingOver: false })}</>,
  Draggable: ({ children }: { children: (p: object, s: object) => React.ReactNode }) =>
    <>{children({ draggableProps: {}, dragHandleProps: {}, innerRef: () => {} }, { isDragging: false })}</>,
}));

function FiltersHarness({ initialHide = false }) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPositions, setSelectedPositions] = useState<string[]>([]);
  const [hideSelected, setHideSelected] = useState(initialHide);
  return (
    <>
      <PlayerFilters
        searchTerm={searchTerm} setSearchTerm={setSearchTerm}
        selectedPositions={selectedPositions} setSelectedPositions={setSelectedPositions}
        hideSelected={hideSelected} setHideSelected={setHideSelected}
        positions={['QB', 'RB']}
      />
      <output>{JSON.stringify({ searchTerm, selectedPositions, hideSelected })}</output>
    </>
  );
}

const state = () => JSON.parse(screen.getByRole('status').textContent!);

describe('PlayerFilters', () => {
  it('filters by name, toggles positions and hides drafted players, then clears it all', async () => {
    const user = userEvent.setup();
    render(<FiltersHarness />);

    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    await user.type(screen.getByPlaceholderText('Search by player name...'), 'jo');
    await user.click(screen.getByText('QB'));
    await user.click(screen.getByText('RB'));
    await user.click(screen.getByText('QB'));
    await user.click(screen.getByRole('switch'));

    expect(state()).toEqual({ searchTerm: 'jo', selectedPositions: ['RB'], hideSelected: true });
    expect(screen.getByRole('button', { name: /^Filters/ })).toHaveTextContent('3');

    await user.click(screen.getByText('All Positions'));
    expect(state().selectedPositions).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Clear All Filters' }));
    expect(state()).toEqual({ searchTerm: '', selectedPositions: [], hideSelected: false });
  });

  it('clears just the search with the x button and collapses again', async () => {
    const user = userEvent.setup();
    render(<FiltersHarness />);

    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    await user.type(screen.getByPlaceholderText('Search by player name...'), 'x');
    const clear = screen.getAllByRole('button').find(b => b.className.includes('absolute'))!;
    await user.click(clear);
    expect(state().searchTerm).toBe('');

    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    expect(screen.queryByPlaceholderText('Search by player name...')).not.toBeInTheDocument();
  });
});

describe('PlayersList', () => {
  const list = (props: Partial<React.ComponentProps<typeof PlayersList>> = {}) => renderWithSWR(
    <PlayersList draftId="7" draft={draft(1)} onPlayerSelect={vi.fn()} selectedPlayer={null} {...props} />,
  );

  it('shows skeletons while loading, then available players sorted by ADP', async () => {
    mockFetch({ '/api/db/draft/7/players': [...players].reverse() });
    list();

    expect(screen.queryByText('Bijan Robinson')).not.toBeInTheDocument();
    await screen.findByText('Bijan Robinson', { selector: 'p' });

    const names = screen.getAllByText(/^(Josh|Bijan|Justin|Travis|Breece|CeeDee)/, { selector: 'p.font-semibold' }).map(e => e.textContent);
    // Josh Allen (pick 1) is hidden by default; Kelce has no ADP so sorts last.
    expect(names).toEqual(['Bijan Robinson', 'Justin Jefferson', 'Breece Hall', 'CeeDee Lamb', 'Travis Kelce']);
  });

  it('selects available players and can show drafted ones faded', async () => {
    const user = userEvent.setup();
    const onPlayerSelect = vi.fn();
    mockFetch({ '/api/db/draft/7/players': players });
    list({ onPlayerSelect });

    await user.click(await screen.findByText('Bijan Robinson', { selector: 'p' }));
    expect(onPlayerSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 2, is_drafted: false }));

    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    await user.click(screen.getByRole('switch'));
    await user.click(await screen.findByText('Josh Allen', { selector: 'p' }));
    expect(onPlayerSelect).toHaveBeenCalledTimes(1);
  });

  it('searches by name or position and filters by fantasy position', async () => {
    const user = userEvent.setup();
    mockFetch({ '/api/db/draft/7/players': [...players, { ...players[0], id: 77, fantasy_positions: null, full_name: null, position: null }] });
    list();
    await screen.findByText('Bijan Robinson', { selector: 'p' });

    await user.click(screen.getByRole('button', { name: /^Filters/ }));
    await user.type(screen.getByPlaceholderText('Search by player name...'), 'wr');
    await waitFor(() => expect(screen.queryByText('Bijan Robinson', { selector: 'p' })).not.toBeInTheDocument());
    expect(screen.getByText('CeeDee Lamb', { selector: 'p' })).toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText('Search by player name...'));
    await user.click(screen.getByText('TE', { selector: 'div' }));
    await waitFor(() => expect(screen.queryByText('CeeDee Lamb', { selector: 'p' })).not.toBeInTheDocument());
    expect(screen.getByText('Travis Kelce', { selector: 'p' })).toBeInTheDocument();
  });

  it('shows an error when players fail to load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    list();
    expect(await screen.findByText('Error loading data')).toBeInTheDocument();
  });

  it('renders nothing extra when the draft has no picks yet', async () => {
    mockFetch({ '/api/db/draft/7/players': players });
    list({ draft: { ...draft(0), picks: undefined as never } });
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByText('Josh Allen', { selector: 'p' })).not.toBeInTheDocument();
  });
});

describe('DraftQueue', () => {
  function QueueHarness({ initial = players.slice(0, 3), onPlayerClick = vi.fn() }) {
    const [queue, setQueue] = useState<typeof players>(initial);
    return (
      <>
        <DraftQueue queue={queue} setQueue={setQueue as never} onPlayerClick={onPlayerClick} />
        <output>{queue.map(p => p.id).join(',')}</output>
      </>
    );
  }
  const order = () => screen.getByRole('status').textContent;

  it('shows an empty state', () => {
    render(<QueueHarness initial={[]} />);
    expect(screen.getByText('No players in queue')).toBeInTheDocument();
  });

  it.each([false, true])('reorders, removes and clears players (mobile=%s)', async (mobile) => {
    setMobile(mobile);
    const user = userEvent.setup();
    render(<QueueHarness />);

    if (!mobile) {
      // Wait for the StrictMode droppable to enable on the next animation frame.
      await screen.findAllByTitle('Move up in queue');
    }
    expect(screen.getByText('(3)')).toBeInTheDocument();

    await user.click(screen.getAllByTitle('Move down in queue')[0]);
    expect(order()).toBe('2,1,3');
    await user.click(screen.getAllByTitle('Move up in queue')[2]);
    expect(order()).toBe('2,3,1');
    await user.click(screen.getAllByTitle('Remove from queue')[0]);
    expect(order()).toBe('3,1');
    await user.click(screen.getByRole('button', { name: /Clear Queue/ }));
    expect(order()).toBe('');
  });

  it('passes ADP players to onPlayerClick', async () => {
    setMobile(true);
    const user = userEvent.setup();
    const onPlayerClick = vi.fn();
    render(<QueueHarness onPlayerClick={onPlayerClick} initial={[players[0], { ...players[1], adp: undefined as never }].map((p, i) => (i === 1 ? (({ adp: _adp, ...rest }) => rest)(p) : p)) as never} />);

    await user.click(screen.getByText('Josh Allen'));
    expect(onPlayerClick).toHaveBeenCalledWith(players[0]);
    await user.click(screen.getByText('Bijan Robinson'));
    expect(onPlayerClick).toHaveBeenCalledTimes(1);
  });

  it('reorders on drag end and ignores drops outside the list (desktop)', async () => {
    const user = userEvent.setup();
    const onPlayerClick = vi.fn();
    render(<QueueHarness onPlayerClick={onPlayerClick} />);
    await screen.findAllByTitle('Move up in queue');

    React.act(() => dragEnd!({ source: { index: 0 }, destination: { index: 2 } }));
    expect(order()).toBe('2,3,1');
    React.act(() => dragEnd!({ source: { index: 0 }, destination: null }));
    expect(order()).toBe('2,3,1');

    await user.click(screen.getByText('Josh Allen'));
    expect(onPlayerClick).toHaveBeenCalledWith(players[0]);
  });
});
