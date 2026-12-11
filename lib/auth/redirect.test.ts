import { describe, expect, it } from 'vitest';
import { safeNextPath } from './redirect';

const origin = 'https://draft.test';

describe('safeNextPath', () => {
  it('keeps a same-origin path with its query and hash', () => {
    expect(safeNextPath('/draft/1?tab=board#pick-3', origin)).toBe('/draft/1?tab=board#pick-3');
  });

  it('defaults to /dashboard when next is missing or empty', () => {
    expect(safeNextPath(null, origin)).toBe('/dashboard');
    expect(safeNextPath('', origin)).toBe('/dashboard');
  });

  it.each([
    ['a userinfo trick', '@evil.test'],
    ['a protocol-relative URL', '//evil.test'],
    ['a backslash protocol-relative URL', '/\\evil.test'],
    ['an absolute URL', 'https://evil.test/dashboard'],
    ['a javascript: URL', 'javascript:alert(1)'],
    ['a relative path', 'dashboard'],
  ])('rejects %s', (_label, next) => {
    expect(safeNextPath(next, origin)).toBe('/dashboard');
  });
});
