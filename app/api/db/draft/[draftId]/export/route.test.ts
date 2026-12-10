import { beforeEach, describe, expect, it, vi } from 'vitest';
import autoTable from 'jspdf-autotable';
import { mockServerSupabase, quietConsole } from '@/test/route';
import { params, request } from '@/test/http';
import { GET } from './route';

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }));
vi.mock('jspdf-autotable', async (importOriginal) => {
  const real = (await importOriginal<{ default: typeof autoTable }>()).default;
  return { default: vi.fn(real) };
});

const ctx = params({ draftId: '7' });
const exportAs = (type?: string) =>
  GET(request(`/api/db/draft/7/export${type ? `?type=${type}` : ''}`), ctx);

const picks = [
  { round_number: 1, pick_number: 1, total_pick_number: 1, players: { full_name: 'Josh Allen', position: 'QB', team: 'BUF' }, teams: { name: 'Alice FC' } },
  { round_number: 2, pick_number: 1, total_pick_number: 2, players: null, teams: null },
];

const withDraft = () => {
  const sb = mockServerSupabase();
  sb.respond('drafts', { data: { id: 7, name: '2026 Draft', leagues: { name: 'BCFL' } } });
  sb.respond('picks', { data: picks });
  return sb;
};

beforeEach(quietConsole);

describe('GET /api/db/draft/[draftId]/export', () => {
  it('401s when signed out', async () => {
    mockServerSupabase(null);
    expect((await exportAs('csv')).status).toBe(401);
  });

  it('exports picks as CSV with N/A for empty picks', async () => {
    withDraft();

    const res = await exportAs('csv');

    expect(res.headers.get('content-type')).toBe('text/csv');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename=draft_export.csv');
    expect((await res.text()).trim().split('\n')).toEqual([
      'Round,Pick,Total Pick,Player Name,Position,NFL Team,Fantasy Team',
      '1,1,1,Josh Allen,QB,BUF,Alice FC',
      '2,1,2,N/A,N/A,N/A,N/A',
    ]);
  });

  it('exports picks as a PDF table, shading even rounds', async () => {
    withDraft();

    const res = await exportAs('pdf');

    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(new TextDecoder().decode((await res.arrayBuffer()).slice(0, 5))).toBe('%PDF-');

    const options = vi.mocked(autoTable).mock.calls[0][1];
    expect(options.body).toEqual([
      [1, 1, 'Josh Allen', 'QB', 'BUF', 'Alice FC'],
      [2, 1, 'N/A', 'N/A', 'N/A', 'N/A'],
    ]);
    const shade = (section: string, rowIndex: number) => {
      const cell = { styles: {} as { fillColor?: number[] } };
      options.didParseCell!({ section, row: { index: rowIndex }, cell } as never);
      return cell.styles.fillColor;
    };
    expect(shade('body', 0)).toEqual([255, 255, 255]);
    expect(shade('body', 1)).toEqual([240, 240, 240]);
    expect(shade('head', 0)).toBeUndefined();
  });

  it('400s for an unknown export type', async () => {
    withDraft();
    expect((await exportAs('xlsx')).status).toBe(400);
  });

  it('500s when the draft lookup fails', async () => {
    mockServerSupabase().respond('drafts', { error: { message: 'boom' } });
    expect((await exportAs('csv')).status).toBe(500);
  });

  it('500s when the picks lookup fails', async () => {
    const sb = mockServerSupabase();
    sb.respond('drafts', { data: { id: 7 } });
    sb.respond('picks', { error: { message: 'boom' } });
    expect((await exportAs('csv')).status).toBe(500);
  });
});
