// ./lib/auth/redirect.ts

const DEFAULT_NEXT_PATH = '/dashboard';

/**
 * Where to send the user after sign-in: `next` if it is a path on `origin`,
 * otherwise /dashboard. `next` comes from the query string, so anything that
 * could leave the site (`//host`, `/\host`, `@host`, absolute URLs) is rejected.
 */
export function safeNextPath(next: string | null, origin: string): string {
  if (!next?.startsWith('/')) return DEFAULT_NEXT_PATH;

  const target = new URL(next, origin);
  if (target.origin !== origin) return DEFAULT_NEXT_PATH;

  return `${target.pathname}${target.search}${target.hash}`;
}
