// Helpers for calling Next route handlers and faking `fetch` in UI tests.
import { NextRequest } from 'next/server';
import { vi } from 'vitest';

export function request(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  return new NextRequest(new URL(path, 'http://localhost'), {
    method: init.method ?? 'GET',
    headers: init.headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
}

export function params<T extends Record<string, string>>(value: T) {
  return { params: Promise.resolve(value) };
}

type Handler = unknown | ((init: RequestInit | undefined, url: URL) => unknown);
type Route = { status?: number; body: Handler };

/**
 * Stub global fetch with a route table keyed by "METHOD /path" (method
 * optional, defaults to GET). Values are a JSON body, `{ status, body }`, or a
 * function of (init, url) returning either. Unknown routes return 404.
 */
export function mockFetch(routes: Record<string, Handler | Route>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const key = [`${method} ${url.pathname}${url.search}`, `${method} ${url.pathname}`, `${url.pathname}${url.search}`, url.pathname]
      .find(k => k in routes);
    if (!key || (method !== 'GET' && !key.startsWith(method))) {
      return new Response(JSON.stringify({ error: 'not mocked' }), { status: 404 });
    }
    let value = routes[key];
    if (typeof value === 'function') value = (value as (i?: RequestInit, u?: URL) => unknown)(init, url);
    const route = (value && typeof value === 'object' && 'body' in (value as object) && 'status' in (value as object))
      ? (value as Route)
      : { status: 200, body: value };
    return new Response(JSON.stringify(route.body), { status: route.status ?? 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
