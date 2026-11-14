---
name: api-client
description: Work with the Calyphant API through the generated `@hey-api/openapi-ts` client and the one wrapper in `src/lib/api`. Use when adding or changing anything that calls the backend, regenerating from `openapi.json`, building against a route's domain doc, or handling API errors.
---

# API client

`openapi.json` is the wire contract (C2). The SDK and types are generated from it into `src/lib/api/generated`, which is committed. Never hand-write a wire type or a per-route fetch for a route the contract describes.

## Schema and insight

- `openapi.json` is the schema: every route, parameter and type. Generation uses nothing else.
- `src/docs/api/*.md` is the insight: why a route exists, who may call it, request and response rules, status codes, error codes to switch on, side effects. Design against the doc, then build with the generated types. Read `src/docs/api/README.md` first, then the domain doc for the route you touch.
- When a doc and the schema disagree on a shape, the schema wins and the doc is reported stale. When a route changes, update both in the same change (C34).

## Commands

- `pnpm api:generate`: regenerate from `openapi.json` (set `OPENAPI_INPUT` for another file).
- `pnpm api:check`: regenerate and fail if `src/lib/api/generated` changed. Run it before committing a contract update.

## What lives where

| File | Holds |
| --- | --- |
| `src/lib/api/generated/` | Generated. Never edit. Imported only from inside `src/lib/api/`. |
| `src/lib/api/client.ts` | `createApiClient`: the generated client with `throwOnError` and one error interceptor. |
| `src/lib/api/errors.ts` | `ApiError` (`status`, `code`, `detail`, `requestId`, `retryAfter`) and `toApiError` over the backend's `{code, error, detail, request_id}` envelope. |
| `src/lib/api/public.ts`, `browser.ts`, `scope.ts` | `publicClient(fetch)`, `browserClient(scope)` and the `Scope` type (account or workspace). |
| `src/lib/api/<domain>.ts` | Thin wrappers: call one generated function, return its `data`. Today only `auth.ts`. |
| `src/lib/api/index.ts` | The only public surface. ESLint rejects imports from `api/generated`. |

Layering follows A2 to A4: transport wrappers hold no policy, the domain layer maps statuses and blockers, view models hold copy.

## Rules

1. **Regenerate, do not patch.** Replace `openapi.json`, run `pnpm api:generate`, read the domain docs' changelog for breaking entries, and fix every caller (C4). No aliases or shims for the old shape.
2. **If it is not in the spec, do not assume it exists.** Say so instead of guessing. Never invent a field, a risk level, a confirmation or an epoch (C1).
3. **If the spec dropped it, delete the frontend code that used it.**
4. **Three doors, one per place a call is made:**
   - `publicClient(fetch)` for routes that need no token (login, register, refresh, password reset, health). It never carries a token.
   - `locals.session.client(scope)` and `locals.session.workspaceClient(id)` in server code: bearer attached from the httpOnly cookie, refreshed per `auth-session`.
   - `browserClient(scope)` in the browser: same origin, so calls reach the allowlisted `/api/v1/*` proxy, which attaches the token. The browser never sees one (C10).
5. **A call names its scope** (`ACCOUNT` or `workspace(id)`). Account routes reject workspace tokens and the reverse (C5).
6. **No retry of a mutation except the documented single token refresh** (C14). A retriable operation carries one idempotency key, generated once per submission and reused only to retry that same submission (C49).
7. **Absorb response variance in one named adapter** (A10), not at each call site.

## Data fetching split

- Server `load` (`+page.server.ts`, `+layout.server.ts`): signed-in data through `locals.session`.
- Universal `load`: only data that needs no token, through `publicClient(fetch)`.
- TanStack Query in the browser: interactive state, polling, mutations and paging. Seed with `load` data as `initialData`. Put the scope (workspace id) in every query key so a workspace switch cannot show another workspace's data (C3, C5).
- Server data is held once. A `$state` copy of a query result is a finding (C3).

## Errors

Switch on `error.code` and `status`, never on `message`.

- `401`: handled below the wrapper by the session (refresh once, then re-login). Features never retry it (C6).
- `403`: usually the wrong token scope or a missing role. Check the scope before anything else.
- `404`, `409`: render the state the doc names. A `409` on a schema change means a stale epoch: re-preview, never apply across it (C44).
- `422`: a boundary failure the client should have prevented (A17). Map `detail` field errors onto the form by field name.
- `429`: honour `Retry-After`, disable the control and show a countdown.
- `5xx`, or a body without the envelope: `code` is `unknown`. Do not parse it, do not retry automatically, show a generic message with the request id.
- `network_error` (status 0) is also what a CORS rejection looks like (`api-network-error-is-not-always-a-lost-connection`).
- Sentry already captures unhandled errors, so do not log them again by hand. Tag with `requestId`. Never send a token, SQL text or row data (C8, C9).

## Never

- Hand write a wire type or a path string for a typed route.
- Read a token in browser code (C10) or log one (C8).
- Add a retry other than the documented single refresh (C14).
