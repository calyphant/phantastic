# API Reference Alignment Audit (Final pass)

Date: 2026-04-23
Scope: `src/lib/api/**` only (per focus constraint: API libraries, not UI/server runtime)
Reference: `src/calyphant_api_reference.md`

## Result

The API client families are now aligned with the reference contract for route shape, method usage, status handling, and stream/pubsub behavior.

## What was re-checked

### 1) Factory/API surface completeness

- `createCalyphantApi()` now exposes the full engine-facing helpers that exist in the API library:
  - `engine.pubsub`
  - `engine.export` helpers (`analyzeBlobDownload`, `downloadBlob`)

This closes the previous surface mismatch where these modules were exported but not wired into the factory return object.

### 2) Shared client transport behavior vs contract expectations

- `ApiClient` now supports configurable `timeoutMs` and `retryPolicy` at both:
  - global config level
  - per-request override level
- retries are method-aware by default (`GET`, `HEAD`, `OPTIONS`, `DELETE`) to avoid replaying non-idempotent writes
- transport failures are normalized to explicit error codes:
  - `TRANSPORT_ERROR`
  - `ABORTED`
- success-path JSON parsing is defensive for empty bodies
- malformed success JSON is normalized into a typed `ApiFailure` (`HTTP_ERROR`) instead of throwing

This improves reliability for all API families without changing route contracts.

### 3) Route-group alignment (high-level)

Checked route coverage and path shapes against the reference for:

- `auth/*`
- `connections/*`
- `schema/*`
- `migrations/*`
- `tables/*`
- `query/*`
- `extensions/*`
- `backups/*`
- `teams/*`
- `users/*`
- `monitoring/*`
- `billing/*`
- `notifications/*`
- `admin/*`
- `health/*`, `metrics`
- `ai/*` (including SSE streaming expectations)
- workspace pubsub websocket route shape

No API-library route mismatches were found in this final pass.

## Intentional non-client endpoint

- `POST /billing/webhook` in the reference is server-to-server and intentionally not implemented as a frontend API client method.

## Final verdict

Within the API-library scope, the code is now in a very good state for information flow and contract alignment.
