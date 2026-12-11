// ./lib/auth/redirect.ts

const DEFAULT_NEXT_PATH = '/dashboard';

/**
 * Where to send the user after sign-in: `next` if it is a path on `origin`,
 * otherwise /dashboard. `next` comes from the query string, so anything that
 * could leave the site (`//host`, `/\host`, `@host`, absolute URLs) is rejected,
 * as is anything the URL parser can't read.
 */
export function safeNextPath(next: string | null, origin: string): string {
  if (!next?.startsWith('/')) return DEFAULT_NEXT_PATH;

  let target: URL;
  try {
    target = new URL(next, origin);
  } catch {
    return DEFAULT_NEXT_PATH;
  }

  if (target.origin !== origin) return DEFAULT_NEXT_PATH;
  // Dot segments can normalise to `//host`, which a relative redirect would
  // treat as another site.
  if (target.pathname.startsWith('//')) return DEFAULT_NEXT_PATH;

  return `${target.pathname}${target.search}${target.hash}`;
}
