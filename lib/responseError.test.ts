import { describe, expect, it } from 'vitest';
import { responseErrorMessage } from './responseError';

const json = (body: unknown, status = 409) => new Response(JSON.stringify(body), { status });

describe('responseErrorMessage', () => {
  it("returns the body's error message", async () => {
    expect(await responseErrorMessage(json({ error: 'That player has already been drafted.' }), 'fallback'))
      .toBe('That player has already been drafted.');
  });

  it('falls back when the body has no error string', async () => {
    expect(await responseErrorMessage(json({}), 'fallback')).toBe('fallback');
    expect(await responseErrorMessage(json({ error: { code: 1 } }), 'fallback')).toBe('fallback');
    expect(await responseErrorMessage(json(null), 'fallback')).toBe('fallback');
  });

  it('falls back when the body is not JSON', async () => {
    expect(await responseErrorMessage(new Response('oops', { status: 500 }), 'fallback')).toBe('fallback');
  });
});
