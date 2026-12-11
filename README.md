# BCFL: Bent City Fantasy League Draft

[![App](https://github.com/donnie-ellis/bcfl/actions/workflows/app.yml/badge.svg)](https://github.com/donnie-ellis/bcfl/actions/workflows/app.yml)
[![Database](https://github.com/donnie-ellis/bcfl/actions/workflows/database.yml/badge.svg)](https://github.com/donnie-ellis/bcfl/actions/workflows/database.yml)
[![CodeQL](https://github.com/donnie-ellis/bcfl/actions/workflows/codeql.yml/badge.svg)](https://github.com/donnie-ellis/bcfl/actions/workflows/codeql.yml)
[![Dependabot](https://img.shields.io/badge/dependabot-enabled-025E8C?logo=dependabot)](.github/dependabot.yml)
[![Coverage ≥ 80%](https://img.shields.io/badge/coverage-%E2%89%A580%25%20enforced-brightgreen)](vitest.config.mts)

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Supabase](https://img.shields.io/badge/Supabase-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Deployed on Vercel](https://img.shields.io/badge/deployed_on-Vercel-000000?logo=vercel)](https://bcfl.vercel.app)

A live fantasy football draft app for a single league. The commissioner sets up the league and
its teams, creates a draft, and runs it; managers sign in with a magic link and make their picks
from a phone or laptop while the draft board updates in real time for everyone, including a
TV-sized kiosk view in the draft room.

Live at **<https://bcfl.vercel.app>**.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Project layout](#project-layout)
- [Getting started](#getting-started)
- [Testing and CI](#testing-and-ci)
- [Code style](#code-style)
- [Third-party components](#third-party-components)

## Features

### Sign-in and roles

- **Email magic link only.** No passwords and no OAuth. Supabase Auth sends the link, and
  `/auth/confirm` exchanges it for a session.
- **Invite-only.** The commissioner invites managers by email from the settings page.
- **Two roles.** The *commissioner* (set by hand in the database) manages the league and drafts.
  *Managers* are linked to the team(s) they own and can pick only for those teams.

### Dashboard (`/dashboard`)

- League overview: name, logo, season, teams and their managers, roster positions and scoring
  categories.
- The list of drafts with their progress. Commissioners can create and delete drafts from here.

### League settings (`/dashboard/settings`, commissioner only)

- League basics (name, logo, season, number of teams, draft type).
- Roster positions and scoring categories.
- Add, edit and delete teams.
- Invite a manager by email.

### Creating a draft

- Choose the name, rounds and draft order. Teams are put in order by drag and drop.
- The draft and every pick slot are created in one database function (`create_draft_with_picks`).
- ADP (average draft position) for the league size and scoring type (standard or PPR) is imported
  from Fantasy Football Calculator, so players can be sorted by where they usually go.

### Drafting (`/draft/[draftId]`)

- **Players**: a virtualized, filterable list of every available player, with ADP, position, NFL
  team and a details panel.
- **Draft**: the picks made so far and what's coming up.
- **My Team**: your roster and remaining needs by position.
- **Queue**: line up players you want, reorder them by drag and drop; drafted players drop out
  automatically.
- Picks go through the `submit_draft_pick` database function, which checks that the pick slot
  belongs to your team (or that you're the commissioner), that it hasn't already been made, and
  advances the draft to the next open pick.
- Every connected client sees new picks immediately through Supabase Realtime.

### Draft board (`/draft/[draftId]/board`)

- The classic grid of every round and pick, with each team's logo and keeper picks marked.
- Commissioners can make or change a pick from any square and mark keepers.
- Works on phone widths with a round selector.

### Kiosk (`/draft/[draftId]/kiosk`, commissioner only)

- A full-screen view for a TV in the draft room: the team on the clock, recent picks, the board,
  and team breakdowns. The commissioner can enter picks from it.

### Export

- Download the finished draft as **CSV** or **PDF** (`/api/db/draft/[draftId]/export?type=csv|pdf`).

### Player data

- Players come from the [Sleeper API](https://docs.sleeper.com/#players) (`/v1/players/nfl`).
- A Vercel cron calls `/api/cron/updatePlayers` every Monday at 08:00 UTC to refresh them. The
  route requires `CRON_SECRET`.

## How it works

```
Browser (React client components)
  │  SWR ──────────────► /api/** route handlers ──► Supabase (Postgres + RLS)
  │  Realtime ◄─────────────────────────────────── picks table changes
  │  Auth (magic link) ─► Supabase Auth
  │
Vercel cron ─► /api/cron/updatePlayers ─► Sleeper API ─► players table
Create draft ─► /api/db/draft/[id]/players/adp ─► Fantasy Football Calculator ADP API
```

- **Authorization lives in the database.** Every table has row-level security. Route handlers use
  a per-request Supabase client carrying the user's session, so RLS applies to every query. The
  service-role client is used only for the cron import and for sending invites.
- **Draft logic lives in Postgres functions** (`create_draft_with_picks`, `submit_draft_pick`,
  `delete_draft`), so the ownership and "already picked" checks hold no matter which page sends
  the pick.
- **Pages read data through SWR** against this app's own `/api` routes, and use the browser
  Supabase client only for auth and Realtime subscriptions.
- **`proxy.ts`** (Next.js middleware) keeps the session cookie fresh and sends signed-out users
  to `/`. Only `/` and `/auth/confirm` are public.

## Project layout

```
app/                          Next.js App Router
  api/**/route.ts             Route handlers (JSON API used by the pages)
  auth/confirm/route.ts       Magic-link and invite landing
  dashboard/                  League dashboard and settings
  draft/[draftId]/            Draft room, plus board/ and kiosk/
components/                   Feature components (PascalCase files)
components/ui/                shadcn/ui primitives (generated by the shadcn CLI)
hooks/                        React hooks
lib/
  supabase/                   Browser, server and middleware Supabase clients
  serverSupabaseClient.ts     Service-role client (cron import and invites only)
  auth/                       isCommissioner, ownsTeam, redirect helpers
  types/                      Hand-written types + generated database.types.ts
  sleeperPlayers.ts           Sleeper API shape and mapping
  playersImport.ts            Batched player import
  adp.ts                      ADP request validation
test/                         Shared Vitest helpers (fake Supabase client, fixtures, UI render)
supabase/
  migrations/                 Schema, functions, triggers and RLS (append-only)
  tests/database/             pgTAP tests
  templates/                  Auth email templates
  seed.sql                    Local seed data (fake names only)
proxy.ts                      Next.js middleware: session refresh + auth gate
vercel.json                   Cron schedule and API cache headers
```

## Getting started

### Prerequisites

- Node.js 24 and npm (the repo uses `package-lock.json`; `.npmrc` sets `legacy-peer-deps`)
- [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) and
  Docker, for the local database

### Setup

```bash
npm install
supabase start                 # local Postgres, Auth, Realtime, Studio and a mail catcher
```

Create `.env.local` (it's gitignored) using the values `supabase status` prints:

| Variable | Used by | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client + server | Local API URL, e.g. `http://127.0.0.1:54321` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | client + server | Local anon key |
| `NEXT_PUBLIC_BASE_URL` | client + server | e.g. `http://localhost:3000`, used for redirect links |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Cron import and invites. Never prefix with `NEXT_PUBLIC_` |
| `CRON_SECRET` | server only | Bearer token the cron route checks |
| `DB_IMPORT_BATCH_SIZE` | server only | Optional, defaults to 100 |

```bash
npm run dev                    # http://localhost:3000
```

Magic-link emails from the local stack land in the local mail catcher at
<http://127.0.0.1:54324>. To
make yourself commissioner locally, sign in once and then run in Studio:

```sql
update profiles set role = 'commissioner' where id = '<your auth user id>';
```

### Database changes

```bash
supabase migration new <name>                                    # new timestamped migration
supabase migration up                                            # apply it locally
supabase gen types typescript --local > lib/types/database.types.ts
```

Migrations are append-only: fix a schema mistake with a new migration, never by editing an old
one. After a schema change, regenerate `database.types.ts` and update the hand-written types and
route handlers that read the changed tables in the same PR.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build (also type-checks test files) |
| `npm run lint` | ESLint (flat config) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest, once |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:coverage` | Vitest with coverage; fails under 80% |

## Testing and CI

Every pull request to `main` runs three GitHub Actions workflows:

| Workflow | Checks |
|---|---|
| [App](.github/workflows/app.yml) | Lint, typecheck, unit tests with coverage (lines, statements, functions and branches ≥ 80%) |
| [Database](.github/workflows/database.yml) | Replays every migration on a fresh Postgres, then pgTAP tests, `supabase db lint` (plpgsql_check) and `supabase db advisors` (security and performance) |
| [CodeQL](.github/workflows/codeql.yml) | `security-extended` static analysis of TypeScript and the workflows themselves; also runs on `main` and weekly |

[Dependabot](.github/dependabot.yml) opens weekly grouped updates for npm packages and GitHub
Actions, with a cooldown so new releases age before they're proposed.

Run the same checks locally:

```bash
npm run lint && npm run typecheck && npm run test:coverage && npm run build
supabase test db
supabase db lint --level warning --fail-on error
supabase db advisors --level warn --fail-on error
```

### App tests (Vitest + React Testing Library)

- Tests sit next to the code they test. `*.test.ts` runs in Node (route handlers, `lib/`);
  `*.test.tsx` runs in jsdom (components and pages).
- Use the helpers in `test/`: a chainable fake Supabase client with queued responses,
  `mockServerSupabase`, `request`/`params`/`mockFetch`, `renderWithSWR`, `setMobile` and
  fixtures. Tests never call a real Supabase project or the real Sleeper API.
- Test behavior: call the handler and assert status and JSON; render, interact with
  `user-event`, and query by role and label.
- Every route handler covers signed out (401), wrong role (403), allowed, and the Supabase error
  path (500).
- A known bug is written as `it.fails(...)` with its issue number, and flipped to `it()` when
  fixed.

### Database tests (pgTAP)

- Files in `supabase/tests/database/`: `01_schema`, `02_rls`, `03_draft_functions`.
- Any migration that adds or changes a table, function, trigger, view, grant or RLS policy ships
  with tests. RLS tests cover the commissioner, a team owner, a non-owner and `anon`.
- Fixtures use fixed fake UUIDs and `@test.local` emails.

## Code style

The short version: **readable, tested code over clever code.** A reviewer should be able to
follow a change in one pass.

### TypeScript

- No new `any`, `@ts-ignore` or `eslint-disable` to get a green build; fix the type instead.
- Name things for what they are: `totalPickNumber`, not `tpn`; `fetchTeamsWithMembers`, not
  `getData`.
- Small functions with one job and early returns. Move logic out of components and route
  handlers into `lib/` where it can be unit tested.
- Comments explain *why*, not *what*.
- Match the file you're in: quote style, semicolons and `@/` imports. Components are mostly
  `const Name: React.FC<Props> = ...` with a default export.

### Route handlers

Every handler follows the same shape:

```ts
export async function GET(request: NextRequest, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const supabase = await createClient();                  // per-request client, RLS applies

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  // isCommissioner / ownsTeam → 403 where the route needs it

  try {
    const { data, error } = await supabase.from('drafts').select('*').eq('id', Number(draftId)).single();
    if (error) throw error;
    return NextResponse.json(data);
  } catch (error) {
    console.error('Error fetching draft:', error);
    return NextResponse.json({ error: 'Failed to fetch draft' }, { status: 500 });
  }
}
```

### UI

- **shadcn/ui first.** Use a component from `components/ui/` when one fits; add a missing one with
  `npx shadcn@latest add <component>`. Compose and wrap them rather than copying their markup.
  Don't hand-edit `components/ui/`.
- Style with Tailwind classes and theme tokens (`bg-card`, `text-muted-foreground`). No hard-coded
  colors except data-driven ones such as position colors. Merge classes with `cn()` from
  `@/lib/utils`.
- Icons from `lucide-react`, toasts from `sonner`.
- The draft views run on phones and on a TV. Check both widths (`useIsMobile` in
  `hooks/use-media-query.ts`) and dark mode.

### Data and security

- Pages fetch through SWR against `/api/...`. The browser Supabase client is for auth and Realtime
  only.
- Authorization belongs in RLS. The service-role client bypasses it, so it's reserved for the
  cron import and `auth.admin.*`, after a commissioner check.
- Only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_BASE_URL` may
  be read in client code.
- No real emails, names or league data in code, tests, fixtures or `seed.sql`. Use `@test.local`
  emails and obviously fake names (real NFL player names from Sleeper are fine).

### Pull requests

- Tests ship in the same PR as the code, and CI must be green.
- Changing an `/api` response shape means updating every caller and its tests in the same PR.
- New dependencies need the owner's sign-off. Install with `npm`, not pnpm or yarn.

## Third-party components

### Platform

| Component | Used for |
|---|---|
| [Next.js](https://nextjs.org) 16 (App Router) | Framework, routing, route handlers, middleware |
| [React](https://react.dev) 19 | UI |
| [TypeScript](https://www.typescriptlang.org) | Language |
| [Supabase](https://supabase.com) | Postgres, [Auth](https://supabase.com/docs/guides/auth) (magic link), [Realtime](https://supabase.com/docs/guides/realtime), row-level security |
| [`@supabase/ssr`](https://supabase.com/docs/guides/auth/server-side) / [`supabase-js`](https://github.com/supabase/supabase-js) | Supabase clients for server and browser |
| [Vercel](https://vercel.com) | Hosting and [cron jobs](https://vercel.com/docs/cron-jobs) |

### UI

| Component | Used for |
|---|---|
| [shadcn/ui](https://ui.shadcn.com) | Component primitives in `components/ui/` |
| [Radix UI](https://www.radix-ui.com/primitives) | Accessible primitives behind shadcn |
| [Tailwind CSS](https://tailwindcss.com) 4 | Styling |
| [`tailwind-merge`](https://github.com/dcastil/tailwind-merge), [`clsx`](https://github.com/lukeed/clsx), [`class-variance-authority`](https://cva.style) | Class merging and variants (`cn()`) |
| [`tailwindcss-animate`](https://github.com/jamiebuilds/tailwindcss-animate) | Animation utilities |
| [lucide-react](https://lucide.dev) | Icons |
| [Sonner](https://sonner.emilkowal.ski) | Toasts |
| [next-themes](https://github.com/pacocoursey/next-themes) | Light and dark mode |
| [Vaul](https://vaul.emilkowal.ski) | Drawer (via shadcn) |
| [cmdk](https://cmdk.paco.me) | Command menu (via shadcn) |
| [Framer Motion](https://motion.dev) | Reorderable team list when creating a draft |
| [`@hello-pangea/dnd`](https://github.com/hello-pangea/dnd) | Drag and drop for the draft queue and team order |
| [TanStack Virtual](https://tanstack.com/virtual) | Virtualized player list |

### Data and utilities

| Component | Used for |
|---|---|
| [SWR](https://swr.vercel.app) | Data fetching and caching in pages |
| [jsPDF](https://github.com/parallax/jsPDF) + [jspdf-autotable](https://github.com/simonbengtsson/jsPDF-AutoTable) | PDF draft export |
| [csv-writer](https://github.com/ryu1kn/csv-writer) | CSV draft export |
| [uuid](https://github.com/uuidjs/uuid) | Import job IDs |

### External APIs

| API | Used for |
|---|---|
| [Sleeper](https://docs.sleeper.com/#players) | NFL player data (read-only, weekly import) |
| [Fantasy Football Calculator](https://fantasyfootballcalculator.com/adp) | ADP by league size and scoring type |

### Testing and tooling

| Component | Used for |
|---|---|
| [Vitest](https://vitest.dev) + [`@vitest/coverage-v8`](https://vitest.dev/guide/coverage) | Unit tests and coverage |
| [React Testing Library](https://testing-library.com/docs/react-testing-library/intro) + [user-event](https://testing-library.com/docs/user-event/intro) + [jest-dom](https://github.com/testing-library/jest-dom) | Component tests |
| [jsdom](https://github.com/jsdom/jsdom) | DOM environment for component tests |
| [pgTAP](https://pgtap.org) | Database tests |
| [ESLint](https://eslint.org) + [`eslint-config-next`](https://nextjs.org/docs/app/api-reference/config/eslint) | Linting |
| [CodeQL](https://codeql.github.com) | Security scanning |
| [Dependabot](https://docs.github.com/en/code-security/dependabot) | Dependency updates |
