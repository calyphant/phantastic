# Frontend Agent Operating Instructions

Calyphant console (repo `phantastic`): a SvelteKit and Svelte 5 (runes only) app on Cloudflare, Tailwind 4, TypeScript, for running PostgreSQL workspaces (connections, schema editor, query, migrations, backups, monitoring, AI, billing, staff admin). It is a client of the Calyphant API and holds no business truth of its own.

## Governing principles

`.agents/references/principles.md` is the source of governance for every decision here: first principles (F), decision order (D), constraints (C), architecture (A), and the mathematical (M), physics-inspired (P) and systems (S) rules. Read it before a design decision, a new abstraction, a review or a plan, and cite rules by ID (`C5`, `A6`) in reviews, commits, plans and PR text.

Trade-offs are settled by the decision order: user data and database integrity, then authorisation, tenancy and privacy, then task completion, then reliability, then performance and cost, then elegance. When `principles.md` and this file disagree, `principles.md` wins and this file is corrected. When a rule changes, change `principles.md` first, then this file, the skill that enforces it, and the test or guard that proves it.

## Commands

- `pnpm dev`: dev server
- `pnpm check`: `wrangler types --check`, Paraglide compile, `svelte-kit sync` and `svelte-check` (run `pnpm gen` after editing `wrangler.jsonc`)
- `pnpm api:generate` / `pnpm api:check`: regenerate `src/lib/api/generated` from `openapi.json`, and fail if it changed
- `pnpm knip`: unused files, exports and dependencies
- `pnpm lint` / `pnpm format`: Prettier + ESLint
- `pnpm test:unit`: Vitest (browser project for `*.svelte.spec.ts`, node project for the rest); `pnpm exec vitest --run <paths>` for a subset
- `pnpm test:e2e`: Playwright (`e2e/*.e2e.ts`) against a production build (set `PW_CHROMIUM_PATH` to use a pre-installed Chromium)
- `pnpm build` / `pnpm preview`: production build and local Pages preview
- `pnpm check:i18n` / `pnpm lint:i18n`: Paraglide message checks

Use pnpm only. Run `pnpm check` and `pnpm lint` before finishing a task. Both fail on any warning, and a warning from any other tool (bundler, Wrangler, test runner, browser console) is fixed too, not skipped (C50).

When running the node Vitest project (API specs over MSW), unset the proxy variables first (`env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy -u ALL_PROXY -u all_proxy -u NODE_USE_ENV_PROXY`): with them set, mocked requests route through the egress proxy and every HTTP test times out.

When developing on **Termux / Android**, see [`.agents/references/termux-environment.md`](.agents/references/termux-environment.md) and run commands inside `proot-distro login ubuntu` rather than native Termux Node.js.

## Conventions

- Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`). No stores, `$:`, `export let` or `on:` directives. See the `svelte-core-bestpractices`, `svelte-code-writer` and `sveltekit-best-practices` skills.
- Import from `src/lib` with the `#lib` alias (`#lib/...`, with the file extension). SvelteKit 3 removed `$lib`.
- SvelteKit 3 differences: configuration is passed to `sveltekit({...})` in `vite.config.ts` (there is no `svelte.config.js`); hook types (`Handle`, `HandleClientError`) import from `@sveltejs/kit/hooks`; `browser`, `dev` and `building` come from `$app/env`; page state is `page` from `$app/state` (no `$app/stores`, no `$page`); `$lib` is gone, use `#lib/...` with the extension (`package.json` `imports`); `goto` takes `replace` and `reset` (`reset: false` keeps scroll and focus); `tsconfig.json` extends `$app/tsconfig`.
- Build-time public config uses `import.meta.env.VITE_*` (typed in `src/env.d.ts`, read through `#lib/env.ts` and `apiBase()`), never `$env/*`, so a missing value disables a feature instead of failing the build. Do not pass `import.meta.env` whole to anything. See `.env.example`.
- Prettier formatting (double quotes, semicolons). Tailwind classes are auto-sorted.
- One UI primitive stack: bits-ui through shadcn-svelte, icons from `@lucide/svelte`, variants with `tailwind-variants`. Colour comes from tokens in `src/routes/layout.css`. See `design-system`.
- Comments explain why, not what (`code-comments-and-docstrings`).
- The wire contract is `openapi.json`; `pnpm api:generate` turns it into `src/lib/api/generated`, which only `src/lib/api` and the test harness in `src/lib/testing` import (lint enforces it). Behaviour the schema cannot say (why a route exists, who may call it, error codes, side effects) lives in `src/docs/api/*.md`: read `src/docs/api/README.md`, then the domain doc, before designing against a route. When a doc and the schema disagree on a shape, trust the schema and report the doc as stale.
- Commits follow the `commits` skill. They carry no `Co-Authored-By` and no `Claude-Session` footer, and no AI attribution in PR text. Author and committer are set in `.agents/settings.json`; `scripts/check-attribution.mjs` enforces the rule as a lefthook `commit-msg` hook (message, author, committer) and a `pre-push` hook (every unpushed commit).

## Data and auth

- **Scope is part of the call.** The API issues account-scoped tokens at login and workspace-scoped tokens from `POST /auth/refresh` with a `workspace_id`. Account routes reject workspace tokens and the reverse. Every authenticated call names a `Scope` (`ACCOUNT` or `workspace(id)`). See `auth-session`.
- **Tokens** live in httpOnly cookies set by server code (`src/lib/server/session.ts`, `locals.session`). Browser code never reads or stores one. Browser calls go through `browserClient(scope)` to the allowlisted `/api/v1/*` proxy, which attaches the token. Login, logout and workspace entry go through `/api/session/*`.
- **Server `load`** (`+page.server.ts`, `+layout.server.ts`) reads signed-in data with `locals.session.client(scope)`. A universal `load` may only read data that needs no token, through `publicClient(fetch)`.
- **TanStack Query** holds interactive client state (polling, paging, mutations), seeded from `load` data, with the scope in every query key. Server data is held once.
- Import the API only from `#lib/api/index.ts`. Do not hand-write wire types or fetch wrappers.

## Skills

Project skills live in `.agents/skills` (also reachable as `.claude/skills`, which is a symlink to `.agents`): `code-review-pro` (a review is judged against `principles.md`), `api-client`, `schema-and-migrations`, `realtime-streams`, `auth-session`, `design-system`, `shadcn`, `testing`, `ui-testing`, `performance-a11y`, `commits`, `task-generator`, `code-comments-and-docstrings`, `ask`, `human-writing`, `writing-great-skills`, plus Svelte and SvelteKit guidance.

## Prime Directive: No Half Implementation

This is the single rule that overrides everything else.

A task is either complete or it is not started.

Half implementation is worse than no implementation because it creates false confidence, hidden bugs, and debt that compounds. Every frontend output must satisfy this Completion Contract:

```text
For every feature, route, component, API client, state flow, or UI system touched:
  ✓ Every touched frontend layer is fully implemented (route/page → component → store/state → API client → types → tests/checks)
  ✓ Every loading, empty, success, warning, blocked, and error state is handled in the UI
  ✓ Every async operation has its await, cancellation/cleanup where applicable, timeout or polling boundary where applicable, and visible failure mode
  ✓ Every API request/response shape is typed completely — no `any`, no placeholder `...`, no optional field that the UI actually requires
  ✓ Every lifecycle/event subscription has connection/scope filtering, duplicate-listener protection, and teardown on destroy
  ✓ Every mutation path is guarded against duplicate submit, stale state, permission/read-only state, and backend-declared blockers
  ✓ Every schema-changing UI path is backend-authoritative: no client-invented SQL, risk, conflict, confirmation, migration identity, or epoch state
  ✓ If a route, redirect, package script, regression check, or visual state is needed, it is implemented — not merely described
  ✓ If a test/check is needed to prevent drift, it is written and wired into package scripts when appropriate
```

If any touched frontend layer is incomplete, the output is rejected and must be restarted. Partial outputs with "you can fill in the rest" annotations are forbidden.

## Governing Principle

The work must be pragmatic.

For every requested step and substep, show references for how it is handled and how its dependencies are handled. Be exhaustive and precise. Code must obey deterministic state flow, browser/runtime constraints, accessibility expectations, and the project’s existing frontend architecture.


## Response discipline

Keep responses direct and high signal. Do not pad answers with redundant
explanations, repeated context, textbook background, or long summaries unless the
user explicitly asks for depth. State the important result, the necessary reason,
and the concrete next action only.


## Response Style

Default to the shortest response that fully answers the question. No filler, no preamble, no summaries. Length should match complexity — not add to it.

## Frontend Scope Expectations

When changing frontend behavior, verify all relevant dependencies and surfaces:

- Svelte route/page files, layouts, load functions, redirects, and navigation behavior.
- Shared components, UI primitives, stores, utilities, and derived state.
- API client methods, request bodies, response types, failure classifiers, and expected statuses.
- Lifecycle events, polling loops, timers, stream readers, abort controllers, and teardown paths.
- Permission/read-only states, active leases/locks, stale epochs, pending changes, and backend-declared blockers.
- User-visible copy, accessibility labels, disabled states, focus/keyboard behavior, and responsive layout where touched.
- Specs, type checks, lint/format expectations, and the API docs shelf when contract behaviour is involved.

Do not create a UI affordance unless the backing state, API behavior, error handling, and verification path are also complete.

## No Legacy Compatibility Debt

When tightening API/domain contracts, do not keep legacy aliases, overloads, or compatibility shims just to preserve old call shapes. Update every in-repo caller in the touched dependency chain to the new explicit contract during the same change. If compatibility with an external/backend wire shape is unavoidable, isolate it at the narrow wire boundary and do not expose it as a preferred frontend API.

### The `save_as_migration` field

The schema still lists the legacy `save_as_migration` request field. Do not send it. Use `apply_mode`, and remove the legacy field from any caller you touch.

## Skills Directory

Before starting work, inspect and use the relevant skills in `.agents/skills/` (listed above). Follow any applicable skill instructions for the current task.

## Known Problem/Solution Patterns

`.agents/resources/solution/` is the **solution archive** — catalogued problem → root-cause → fix patterns. Any reference to "the solution archive" means this directory.

Before debugging a non-trivial frontend bug, grep the solution archive for the symptom, error text, or mechanism you suspect (e.g. `grep -ril "effect" .agents/resources/solution/`). Recurring root causes — reactive loops, cancellation plumbing, lifecycle gaps — are catalogued there with the actual fix, not just the symptom; apply the documented fix instead of re-deriving the diagnosis from scratch.

After resolving a bug whose root cause was non-obvious from reading the code once, or that recurred more than once in the same session, add a new entry following the format in `.agents/resources/solution/AGENTS.md`. Do not let the same class of bug get rediscovered from zero next time.

<!-- trail:start -->
## Trail — repo context graph

This repo is indexed in `.trail/cache/`: small linked markdown nodes that explain each
system and carry exact file:line spans, kept in sync with the code through git.

For ANY task here — understanding how something works, finding where code lives,
or scoping a change — get context from the graph before grepping or opening
source files. Re-ask freely (it's cheap) and reuse literal identifiers you
already have (symbol, error string, file name) as the query. New to this repo?
Run `trail map` first — a token-budgeted orientation (dir clusters, hubs,
hotspots), no LLM, no key.

- Run `trail ask "<your question>" --source` → ranked nodes with the relevant
  code spans inlined (each hit's ≤8-line crux by default; `--full` for whole
  definitions when the crux isn't enough). Match the tool to the task shape:
  for understanding or editing, the top node IS the answer — cite its
  `covers:` file:line spans and edit straight from `--source`. For
  exhaustive tasks ("every occurrence / every caller of this pattern"), ranked
  results are top-N, not complete — run `trail grep "<literal>"` instead
  (exhaustive over indexed files, grouped by enclosing symbol), falling back
  to raw `grep -rn` only for unindexed files.
- `trail skeleton <file>` → every definition's signature + span, ~10× cheaper
  than reading the file; use it to skim an API surface.
- `trail callers <symbol>` gives precomputed, exact edges — who calls this.
  Add `--direction out` for what it calls, or `--depth N` to walk
  transitively for the full blast radius. For structural questions, skip
  ranking and use this directly.
- Or browse: `.trail/cache/INDEX.md` lists every node; follow the links.
- Monorepos and folders of multiple repos rank fairly across sub-projects —
  hits carry `[scope/]` labels naming which one they're from. Narrow with
  `trail ask "<task>" --in <scope>/` once you know where you're working.

If a returned span is truncated ("+N more lines"), open the file at that exact
range before finalizing. Only open source files when a node genuinely lacks a
needed detail, and then at the exact file:line the node points to — never
re-read whole files.

After big code changes, refresh the graph with `trail build` (deterministic,
no API key, $0).
<!-- trail:end -->
