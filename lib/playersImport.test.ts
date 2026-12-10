import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseMock } from '@/test/supabase';
import { fetchAllSleeperPlayers } from './sleeperPlayers';
import { getJobStatus, importPlayers } from './playersImport';

vi.mock('./sleeperPlayers', () => ({ fetchAllSleeperPlayers: vi.fn() }));

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ sleeper_id: String(i), full_name: `Player ${i}` }));

const jobUpserts = (sb: ReturnType<typeof createSupabaseMock>) =>
  sb.queries('import_jobs').map(ops => ops.find(([m]) => m === 'upsert')![1][0]);

describe('importPlayers', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('upserts players in batches of 100 keyed on sleeper_id and tracks job progress', async () => {
    vi.mocked(fetchAllSleeperPlayers).mockResolvedValue(players(150) as never);
    const sb = createSupabaseMock();

    await importPlayers(sb.client as never, 'job-1');

    const upserts = sb.queries('players').map(ops => ops.find(([m]) => m === 'upsert')![1]);
    expect(upserts).toHaveLength(2);
    expect((upserts[0][0] as unknown[]).length).toBe(100);
    expect((upserts[1][0] as unknown[]).length).toBe(50);
    expect(upserts[0][1]).toEqual({ onConflict: 'sleeper_id' });
    expect((upserts[0][0] as { updated_at: string }[])[0].updated_at).toEqual(expect.any(String));

    expect(jobUpserts(sb)).toEqual([
      { id: 'job-1', status: 'in_progress', progress: 0 },
      { id: 'job-1', status: 'in_progress', progress: 100 },
      { id: 'job-1', status: 'in_progress', progress: 150 },
      { id: 'job-1', status: 'complete', progress: 150 },
    ]);
  });

  it('skips job tracking when no job id is given', async () => {
    vi.mocked(fetchAllSleeperPlayers).mockResolvedValue(players(3) as never);
    const sb = createSupabaseMock();

    await importPlayers(sb.client as never);

    expect(sb.queries('import_jobs')).toHaveLength(0);
    expect(sb.queries('players')).toHaveLength(1);
  });

  it('marks the job errored and rethrows when an upsert fails', async () => {
    vi.mocked(fetchAllSleeperPlayers).mockResolvedValue(players(150) as never);
    const sb = createSupabaseMock();
    sb.respond('players', { error: null }, { error: { message: 'boom' } });

    await expect(importPlayers(sb.client as never, 'job-1')).rejects.toThrow('Failed to upsert players');

    expect(jobUpserts(sb).slice(-2)).toEqual([
      { id: 'job-1', status: 'error', progress: 100 },
      { id: 'job-1', status: 'error', progress: 0 },
    ]);
  });

  it('marks the job errored when fetching from Sleeper fails', async () => {
    vi.mocked(fetchAllSleeperPlayers).mockRejectedValue(new Error('sleeper down'));
    const sb = createSupabaseMock();

    await expect(importPlayers(sb.client as never, 'job-1')).rejects.toThrow('sleeper down');
    expect(jobUpserts(sb).at(-1)).toEqual({ id: 'job-1', status: 'error', progress: 0 });
  });

  it('keeps importing when a job-status write fails', async () => {
    vi.mocked(fetchAllSleeperPlayers).mockResolvedValue(players(1) as never);
    const sb = createSupabaseMock();
    sb.respond('import_jobs', { error: { message: 'rls' } });

    await expect(importPlayers(sb.client as never, 'job-1')).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith('Error updating job status:', { message: 'rls' });
  });

  it('keeps importing when a job-status write throws', async () => {
    vi.mocked(fetchAllSleeperPlayers).mockResolvedValue(players(1) as never);
    const sb = createSupabaseMock();
    const realFrom = sb.client.from;
    sb.client.from = vi.fn((table: string) => {
      if (table === 'import_jobs') throw new Error('network');
      return realFrom(table);
    });

    await expect(importPlayers(sb.client as never, 'job-1')).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith('Unexpected error updating job status:', expect.any(Error));
  });
});

describe('getJobStatus', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('returns the job row', async () => {
    const sb = createSupabaseMock();
    sb.respond('import_jobs', { data: { status: 'complete', progress: 10, metadata: null } });

    expect(await getJobStatus(sb.client as never, 'job-1')).toEqual({ status: 'complete', progress: 10, metadata: null });
    expect(sb.queries('import_jobs')[0]).toContainEqual(['eq', ['id', 'job-1']]);
  });

  it('returns null on a query error', async () => {
    const sb = createSupabaseMock();
    sb.respond('import_jobs', { error: { message: 'not found' } });
    expect(await getJobStatus(sb.client as never, 'job-1')).toBeNull();
  });

  it('returns null when the query throws', async () => {
    const sb = createSupabaseMock();
    sb.client.from = vi.fn(() => {
      throw new Error('network');
    });
    expect(await getJobStatus(sb.client as never, 'job-1')).toBeNull();
  });
});
