# Frontend Agent Operating Instructions

Calyphant console (repo `phantastic`): a SvelteKit and Svelte 5 (runes only) app on Cloudflare, Tailwind 4, TypeScript, for running PostgreSQL workspaces (connections, schema editor, query, migrations, backups, monitoring, AI, billing, staff admin). It is a client of the Calyphant API and holds no business truth of its own.

## Governing principles

`.agents/references/principles.md` is the source of governance for every decision here: first principles (F), decision order (D), constraints (C), architecture (A), and the mathematical (M), physics-inspired (P) and systems (S) rules. Read it before a design decision, a new abstraction, a review or a plan, and cite rules by ID (`C5`, `A6`) in reviews, commits, plans and PR text.

Trade-offs are settled by the decision order: user data and database integrity, then authorisation, tenancy and privacy, then task completion, then reliability, then performance and cost, then elegance. When `principles.md` and this file disagree, `principles.md` wins and this file is corrected. When a rule changes, change `principles.md` first, then this file, the skill that enforces it, and the test or guard that proves it.

## Commands

- `pnpm dev`: dev server
- `pnpm check`: `svelte-kit sync` + `svelte-check`
- `pnpm lint` / `pnpm format`: Prettier + ESLint
- `pnpm test`: the chained contract scripts and unit tests; `pnpm exec vitest --run <paths>` for a subset
- `pnpm build` / `pnpm preview`: production build and local preview

Use pnpm only. Run `pnpm check` and `pnpm lint` before finishing a task.

## Conventions

- Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`). No stores, `$:`, `export let` or `on:` directives. See the `svelte-core-bestpractices`, `svelte-code-writer` and `sveltekit-best-practices` skills.
- Import from `src/lib` with the `#lib` alias (`#lib/...`, with the file extension). SvelteKit 3 removed `$lib`.
- SvelteKit 3 differences: configuration is passed to `sveltekit({...})` in `vite.config.ts` (there is no `svelte.config.js`); hook types (`Handle`, `HandleClientError`) import from `@sveltejs/kit/hooks`; `browser`, `dev` and `building` come from `$app/env`; page state is `page` from `$app/state` (no `$app/stores`, no `$page`); `$lib` is gone, use `#lib/...` with the extension (`package.json` `imports`); `goto` takes `replace` and `reset` (`reset: false` keeps scroll and focus); `tsconfig.json` extends `$app/tsconfig`.
- Environment variables are declared in `src/env.ts` (`defineEnvVars`) and read from `$app/env/public`. Never read `import.meta.env.PUBLIC_*` or `$env/*`; the latter no longer exists. See `.env.example`.
- Prettier formatting (double quotes, semicolons). Tailwind classes are auto-sorted.
- One UI primitive stack: bits-ui through shadcn-svelte, icons from `@lucide/svelte`, variants with `tailwind-variants`. Colour comes from tokens in `src/app.css`. See `design-system`.
- Comments explain why, not what (`code-comments-and-docstrings`).
- The wire contract is `openapi.json`; `pnpm api:generate` turns it into `src/lib/api/generated`, and routes move to it one at a time (see `api-client` and `plan/api/openapi-coverage.md`). Behaviour the schema cannot say lives in `src/docs/api/*.md` (read `src/docs/api/README.md` first). When a doc and the schema disagree on a shape, trust the schema and report the doc as stale.
- Commits follow the `commits` skill. They carry no `Co-Authored-By` and no `Claude-Session` footer, and no AI attribution in PR text. Author and committer are set in `.agents/settings.json`.

## Starter

`starter/` is a runnable base to restart the console from: SvelteKit 3, Paraglide with `en` and `de` and a language switcher, typed env, Sentry, tests, CI. `node starter/scripts/scaffold.mjs <dir>` copies it together with the live `.agents`, `AGENTS.md` and `openapi.json`. Read `starter/README.md`. Keep it working: change a shared convention in the app and the starter in the same commit.

## Skills

Project skills live in `.agents/skills` (also reachable as `.claude/skills`, which is a symlink to `.agents`): `code-review-pro` (a review is judged against `principles.md`), `api-client`, `schema-mutations`, `migrations-ux`, `realtime-streams`, `auth-session`, `design-system`, `shadcn`, `testing`, `ui-testing`, `performance-a11y`, `commits`, `task-generator`, `code-comments-and-docstrings`, `ask`, `human-writing`, `writing-great-skills`, plus Svelte and SvelteKit guidance.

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
- Static regression scripts, type checks, lint/format expectations, and route coverage documentation when contract behavior is involved.

Do not create a UI affordance unless the backing state, API behavior, error handling, and verification path are also complete.

## No Legacy Compatibility Debt

When tightening API/domain contracts, do not keep legacy aliases, overloads, or compatibility shims just to preserve old call shapes. Update every in-repo caller in the touched dependency chain to the new explicit contract during the same change. If compatibility with an external/backend wire shape is unavoidable, isolate it at the narrow wire boundary and do not expose it as a preferred frontend API.

### Temporary Migration Shim: `stripLegacySaveAsMigration`

`stripLegacySaveAsMigration` exists only as temporary cleanup debt from the migration-contract transition. Do not add new callers, re-export it as a public pattern, or build abstractions/features/tests that depend on it. When touching any schema-changing dependency chain that still sends `save_as_migration`, remove that legacy field from the caller and types, use `apply_mode` instead, and delete the shim once the remaining in-repo callers are gone.

## Skills Directory

Before starting work, inspect and use the relevant skills in `.agents/skills/` (listed above). Follow any applicable skill instructions for the current task.

## Known Problem/Solution Patterns

`.agents/resources/solution/` is the **solution archive** — catalogued problem → root-cause → fix patterns. Any reference to "the solution archive" means this directory.

Before debugging a non-trivial frontend bug, grep the solution archive for the symptom, error text, or mechanism you suspect (e.g. `grep -ril "effect" .agents/resources/solution/`). Recurring root causes — reactive loops, cancellation plumbing, lifecycle gaps — are catalogued there with the actual fix, not just the symptom; apply the documented fix instead of re-deriving the diagnosis from scratch.

After resolving a bug whose root cause was non-obvious from reading the code once, or that recurred more than once in the same session, add a new entry following the format in `.agents/resources/solution/AGENTS.md`. Do not let the same class of bug get rediscovered from zero next time.
