import { describe, expect, it } from 'vitest';
import { createSupabaseMock } from '@/test/supabase';
import { isCommissioner, ownsTeam } from './authz';

describe('isCommissioner', () => {
  it('is true only for the commissioner role', async () => {
    const sb = createSupabaseMock();
    sb.respond('profiles', { data: { role: 'commissioner' } }, { data: { role: 'manager' } });

    expect(await isCommissioner(sb.client as never, 'u1')).toBe(true);
    expect(await isCommissioner(sb.client as never, 'u1')).toBe(false);
    expect(sb.queries('profiles')[0]).toContainEqual(['eq', ['id', 'u1']]);
  });

  it('is false when the profile lookup fails or finds nothing', async () => {
    const sb = createSupabaseMock();
    sb.respond('profiles', { error: { message: 'boom' } }, { data: null });

    expect(await isCommissioner(sb.client as never, 'u1')).toBe(false);
    expect(await isCommissioner(sb.client as never, 'u1')).toBe(false);
  });
});

describe('ownsTeam', () => {
  it('is true when a team_members row links the user to the team', async () => {
    const sb = createSupabaseMock();
    sb.respond('team_members', { data: { id: 1 } }, { data: null });

    expect(await ownsTeam(sb.client as never, 'u1', 7)).toBe(true);
    expect(await ownsTeam(sb.client as never, 'u1', 7)).toBe(false);
    expect(sb.queries('team_members')[0]).toEqual(expect.arrayContaining([
      ['eq', ['user_id', 'u1']],
      ['eq', ['team_id', 7]],
    ]));
  });

  it('is false on a query error', async () => {
    const sb = createSupabaseMock();
    sb.respond('team_members', { error: { message: 'boom' } });
    expect(await ownsTeam(sb.client as never, 'u1', 7)).toBe(false);
  });
});
