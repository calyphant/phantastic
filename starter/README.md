# Starter

A runnable base to restart the console from. Nothing here is the old app. It holds what the
revamp should not have to rebuild: the stack, the languages, the tests, the CI and the rules.

## Start a new project

```bash
node starter/scripts/scaffold.mjs ../calyphant-next
cd ../calyphant-next
pnpm install && pnpm gen && pnpm check
pnpm dev
```

The scaffold copies this folder, then the live `.agents` (skills and principles), `AGENTS.md` and
`openapi.json` from the repo root, so they are never a second copy. It adds `.claude` and
`CLAUDE.md` as symlinks and a `NEXT.md` checklist.

To work on the starter itself, run the same commands in `starter/`.

## What is in it

| Area | What | Where |
| --- | --- | --- |
| Stack | SvelteKit 3.2, Svelte 5 runes, Tailwind 4, TypeScript, Vite 8, Cloudflare adapter 8 | `vite.config.ts` (Kit config lives there, no `svelte.config.js`) |
| Languages | Paraglide 2 with `en` and `de`, URL strategy (`/de/...`), cookie and base locale fallback, a switcher built from plain links | `project.inlang`, `messages/`, `src/hooks.ts`, `src/hooks.server.ts`, `LocaleSwitcher.svelte` |
| Env | typed public variables | `src/env.ts`, read from `$app/env/public` |
| Errors | Sentry 11, off without a DSN | `src/hooks*.ts` |
| Design | semantic tokens, dark mode, one z-index scale | `src/routes/layout.css` |
| API | `@hey-api/openapi-ts` config, `pnpm api:generate`, `pnpm api:check` | `openapi-ts.config.ts` |
| Tests | Vitest (browser project for `*.svelte.spec.ts`, node for the rest) and Playwright against a production build | `vite.config.ts`, `e2e/` |
| Quality | ESLint 10, Prettier, `lint:i18n` (no dynamic message access), `check:i18n`, lefthook, CI | `eslint*.js`, `lefthook.yml`, `.github/workflows/ci.yml` |
| Agents | skills, principles with rule IDs, solution archive, `AGENTS.md` | copied from the repo root by the scaffold |

## Languages

Messages live in `messages/<locale>.json` and are used as `m.key({ params })` from
`#paraglide/messages.js`. Every string a person reads goes through one (no hardcoded copy).

- **Add a language:** add the code to `locales` in `project.inlang/settings.json`, create
  `messages/<code>.json`, run `pnpm machine-translate`, then have a person review it. The switcher
  lists whatever `locales` holds, with each language written in itself.
- **Plurals:** use the object form of a message (see `home_items_count`). The rule is in the
  message, so a language with more plural forms needs no code.
- **Links:** build every internal `href` with `localizeHref()`, or the visitor loses their language
  on the next click.
- **Routes** are written without the prefix; `reroute` in `src/hooks.ts` maps `/de/about` to
  `/about`.
- `pnpm lint:i18n` fails on a dynamically built message key, which would hide it from unused-message
  detection.

## Decisions carried over

These are choices the old app made late and expensively. Keep them.

- Rune-only Svelte, no stores, no `$:`, no `export let`.
- `#lib/...` imports with the file extension (Kit 3 removed `$lib`).
- Page state from `$app/state`, `browser` and `dev` from `$app/env`, hook types from
  `@sveltejs/kit/hooks`.
- The backend decides risk, confirmations and blockers; the UI renders them.
- One token refresh, pinned to the minted token, never a loop.
- Generated types for every typed route; hand-written types only where the contract says
  `unknown`.
- Tokens in `httpOnly` cookies from the first commit. The old app did not, and it is the largest
  structural debt it carries.

## Held back on purpose

`typescript` 7, `vitest` 5, `vitest-browser-svelte` 3 and `tailwind-variants` 4 are newer majors the
stack has not been checked against.

## Port order from the old app

1. The API transport and the generated client (`src/lib/api/transport.ts`, `client.ts` in the old
   app), with the tests in `transport.test.ts`.
2. Auth and session (`auth-session` skill), with `httpOnly` cookies.
3. The stores that model workflows (`schema-mutation`, `schema-epoch`, `migrations/*`), each with
   its test beside it.
4. Streams (`realtime-streams` skill), then pages.
5. Only the contract-script ideas worth keeping, as tests through a fake `fetch`.

`plan/api/openapi-coverage.md` in the old repo says which routes the generator can type today.
