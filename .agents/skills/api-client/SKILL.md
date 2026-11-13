---
name: api-client
description: Work with the Calyphant API through the generated `@hey-api/openapi-ts` client and the hand-written layer that is still migrating. Use when adding or changing anything that calls the backend, regenerating from `openapi.json`, handling API errors, or implementing a backend API doc change.
---

# API client

`openapi.json` is the wire contract (C2). The SDK and types are generated from it into `src/lib/api/generated`. Do not hand write a type for a route the contract describes.

`openapi.json` gives the schema only. The reasons behind a route, who may call it, its error codes and side effects live in `src/docs/api/*.md` (read `src/docs/api/README.md` first). When a doc and the schema disagree on a shape, the schema wins and the doc is reported stale. When a route changes, update both in the same change (C34).

## Commands

- `pnpm api:generate`: regenerate from `openapi.json` (set `OPENAPI_INPUT` for another file).
- `pnpm api:check`: regenerate and fail if `src/lib/api/generated` changed. Run it before committing a contract update.
- `pnpm api:coverage`: rewrite `plan/api/openapi-coverage.md`, the list of routes whose 2xx response is untyped.

## Layers (A2 to A4)

| Layer | Where | Rule |
| --- | --- | --- |
| Generated | `src/lib/api/generated` | Never edit. Imported only by the wrappers and `index.ts`. |
| Transport | `client.ts`, `transport.ts` | `ApiClient.generated` is the generated client wired to the app's fetch. `fetchWithAuthRetry` is the one token refresh and retry, pinned to the minted token (C5, C6). `toApiResult` turns an SDK result into the `ApiResult` callers already use. |
| Domain wrappers | `src/lib/api/{iam,engine,platform,ai}/*.ts` | Thin: call a generated function, return `toApiResult(...)`. Keep adapters that absorb contract quirks (`numericPlanLimits`) in one named place (A10). |
| Views | stores, pages | Never see the generated shapes' awkward parts. |

## Migrating a route to the generated SDK

1. Check `plan/api/openapi-coverage.md`. If the route's 2xx response is untyped, leave it on `client.request` and note it for the backend: the SDK would return `unknown`.
2. Replace the method body with `toApiResult(generatedFn({ client: this.client.generated, path, query, body, headers: bearer(this.client, { token, auth: true }), signal }))`.
3. Remove the explicit return annotation so the generated type flows out. Do not cast to the old hand-written type: a cast hides drift.
4. Run `pnpm check`. A type error in a caller is a real mismatch between the page and the contract; fix the page, or add one named adapter.
5. Delete the hand-written type once nothing imports it, and delete the per-route contract script that regex-matched the old source. Replace it with a test through a fake `fetch` if the route has behaviour worth pinning (see `transport.test.ts`).
6. Idempotency headers, multipart bodies and streams stay hand-written until the SDK path is proven for them. Streams (`stream.ts`, SSE, WebSocket) are not generated (`realtime-streams`).

## Errors

All failures go through `normalizeApiError` into `ApiError`. Branch on status plus the documented `detail` shape, not on message text. 422 is a boundary failure the client should have prevented (A17): validate before sending.

## Never

- Hand write a wire type or a path string for a typed route.
- Read a token in new browser code (C10), or log one (C8).
- Add a retry other than the documented single refresh (A12, C14).
