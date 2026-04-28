# Extensions API Handshake Contract (Frontend ↔ Backend)

_Last updated: April 27, 2026_

This document defines the request/response contract after the recent extension metadata changes:

1. Connection extension listing now uses platform catalogue metadata when available.
2. Superadmins can trigger extension catalogue recalculation without app restart.

Use this as the source of truth for frontend integration.

---

## 1) Global Request Expectations

### Base path
All routes below are mounted under the API prefix used by the app (example: `/api/v1`).

### Auth
These endpoints require bearer authentication.

**Header**
```http
Authorization: Bearer <access_token>
```

### Content type
- `GET` requests: no body.
- `POST` requests with body: send JSON.

**Header**
```http
Content-Type: application/json
```

### Response format
Responses are plain JSON objects (not wrapped in a shared `data` envelope).

---

## 2) Endpoint Changes and Contracts

## 2.1 GET `/extensions/{connection_id}`

Returns all available PostgreSQL extensions on the target connection with install status.

### Behavior update
The response now prefers metadata from `extension_catalog` (display name, category, docs URL, etc.) when present, and falls back to static mapping or raw PostgreSQL metadata.

### Success response (`200`)
```json
{
  "extensions": [
    {
      "name": "pg_trgm",
      "default_version": "1.6",
      "installed_version": "1.6",
      "installed": true,
      "display_name": "pg_trgm",
      "description": "Trigram-based fuzzy text search",
      "category": "search",
      "requires_superuser": false,
      "docs_url": "https://www.postgresql.org/docs/current/pgtrgm.html",
      "is_curated": true
    }
  ],
  "installed_count": 2,
  "total_available": 95
}
```

### Field contract
- `extensions[]`: list of extension objects.
- `installed_count`: number of rows where `installed=true`.
- `total_available`: total extension count returned from `pg_available_extensions`.

---

## 2.2 GET `/extensions/{connection_id}/installed`

Returns only installed extensions for the target connection.

### Success response (`200`)
```json
{
  "extensions": [
    {
      "name": "plpgsql",
      "installed": true,
      "category": "language",
      "is_curated": true
    }
  ],
  "count": 2
}
```

### Field contract
- `extensions[]`: filtered subset where `installed=true`.
- `count`: equals `len(extensions)`.

---

## 2.3 POST `/admin/extensions/recalculate`

Superadmin endpoint to recalculate extension catalogue entries without restart.

## Request body
```json
{
  "force_refresh_external": false
}
```

### Input contract
- `force_refresh_external` (boolean, optional; default `false`)
  - `false`: only runs idempotent seed/repair (`seed_catalogue`).
  - `true`: additionally refreshes metadata for all current catalogue entries from external providers.

### Success response (`200`)
```json
{
  "ok": true,
  "seeded_now": 0,
  "total_entries": 107,
  "refreshed": 0,
  "force_refresh_external": false
}
```

### Field contract
- `ok`: operation success boolean.
- `seeded_now`: number of new rows inserted by current recalculation.
- `total_entries`: total rows in platform extension catalogue after run.
- `refreshed`: number of entries externally refreshed in this run.
- `force_refresh_external`: echoes request mode for UI state confirmation.

---

## 3) Status Semantics for Admin Diagnostics Cards

For UI consistency across admin cards/actions, use this status enum:

- `success` — operation fully healthy/completed.
- `warning` — partial degradation; feature may still function.
- `info` — informative/non-critical state.
- `error` — failed or unavailable.

> Note: `/admin/extensions/recalculate` currently returns `{ "ok": true/false implied by HTTP }` and does not yet emit the diagnostics-style status enum directly.

---

## 4) Error Handling Contract

### HTTP status code handling
Frontend should use status code as primary signal:

- `200/201`: success.
- `400`: bad input or invalid operation.
- `401`: unauthenticated.
- `403`: authenticated but not permitted (e.g., non-superadmin on admin routes).
- `404`: resource not found.
- `503`: service temporarily unavailable (e.g., pool/DB issues).

### Error body
FastAPI-style errors are returned as:
```json
{
  "detail": "human-readable error message"
}
```

### UI mapping recommendation
- Show `detail` directly for operator-facing admin errors.
- For end-user UI, map known backend `detail` strings to friendlier copy where needed.

---

## 5) Frontend Handshake Checklist

When calling extensions APIs:

1. Always send `Authorization: Bearer <token>`.
2. Treat `total_available` as source of truth for available extension count per connection.
3. Render by `category`; handle fallback `"other"` gracefully.
4. Use `is_curated` to decide confidence indicators/tooltips.
5. On admin recalculation action:
   - POST `/admin/extensions/recalculate`.
   - Display returned counts (`seeded_now`, `total_entries`, `refreshed`).
   - Optionally re-fetch extension list views after success.

---

## 6) Backward Compatibility Notes

- Existing extension list shapes are preserved; metadata quality is improved when catalogue rows exist.
- Admin recalculation is additive (new endpoint), so no breaking change for current clients.
