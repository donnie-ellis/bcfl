// A fake Supabase client for unit tests.
//
// `from(table)` returns a chainable query builder: every method (select, eq,
// order, range, single, ...) returns the same builder, and awaiting it
// resolves to the next queued result for that table. Results are consumed in
// the order the queries are awaited. Unqueued queries resolve to
// `{ data: null, error: null }`.
//
//   const sb = createSupabaseMock({ user: { id: 'u1' } });
//   sb.respond('drafts', { data: { id: 1 } });
//   sb.respondRpc('delete_draft', { error: null });
//   ...
//   expect(sb.queries('drafts')[0]).toContainEqual(['eq', ['id', 1]]);
import { vi } from 'vitest';

export type Result = { data?: unknown; error?: unknown; count?: number | null };
type Op = [string, unknown[]];

export function createSupabaseMock({ user = null as { id: string; email?: string } | null } = {}) {
  const queued = new Map<string, Result[]>();
  const calls: { table: string; ops: Op[] }[] = [];

  const take = (key: string): Result => {
    const queue = queued.get(key);
    const result = queue && queue.length ? queue.shift()! : {};
    return { data: null, error: null, ...result };
  };

  const builder = (table: string) => {
    const ops: Op[] = [];
    calls.push({ table, ops });
    let result: Result | undefined;
    const chain: Record<string | symbol, unknown> = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'then') {
          result ??= take(table);
          const settled = result;
          return (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve(settled).then(resolve, reject);
        }
        return (...args: unknown[]) => {
          ops.push([String(prop), args]);
          return chain;
        };
      },
    });
    return chain;
  };

  const channel = {
    on: vi.fn(),
    subscribe: vi.fn(),
  };
  channel.on.mockReturnValue(channel);
  channel.subscribe.mockReturnValue(channel);

  const client = {
    from: vi.fn((table: string) => builder(table)),
    rpc: vi.fn((name: string, args?: unknown) => {
      calls.push({ table: `rpc:${name}`, ops: [['rpc', [args]]] });
      return Promise.resolve(take(`rpc:${name}`));
    }),
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(),
    auth: {
      getUser: vi.fn(async () => ({ data: { user }, error: null })),
      signInWithOtp: vi.fn(async () => ({ error: null })),
      signOut: vi.fn(async () => ({ error: null })),
      exchangeCodeForSession: vi.fn(async () => ({ error: null })),
      verifyOtp: vi.fn(async () => ({ error: null })),
      onAuthStateChange: vi.fn((_callback: (event: string, session: unknown) => void) => ({
        data: { subscription: { unsubscribe: vi.fn() } },
      })),
      admin: {
        inviteUserByEmail: vi.fn(async () => ({ data: { user: { id: 'invited-user' } }, error: null })),
      },
    },
  };

  return {
    client,
    channel,
    /** Queue results for `from(table)` (or `rpc:name` via respondRpc), consumed in await order. */
    respond(table: string, ...results: Result[]) {
      queued.set(table, [...(queued.get(table) ?? []), ...results]);
    },
    respondRpc(name: string, ...results: Result[]) {
      this.respond(`rpc:${name}`, ...results);
    },
    /** Make the next isCommissioner() check (a `profiles` role lookup) pass or fail. */
    asCommissioner(isCommissioner = true) {
      this.respond('profiles', { data: { role: isCommissioner ? 'commissioner' : 'manager' } });
    },
    /** The recorded builder calls for each query against `table`, in creation order. */
    queries(table: string): Op[][] {
      return calls.filter(c => c.table === table).map(c => c.ops);
    },
  };
}

export type SupabaseMock = ReturnType<typeof createSupabaseMock>;
