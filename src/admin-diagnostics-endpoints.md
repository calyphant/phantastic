# Admin Diagnostics API Contract

This document defines the superadmin-only diagnostics endpoints used by the frontend ops surfaces.

## Goals

- Provide **single-check diagnostics** for targeted probing.
- Provide an **overview endpoint** that executes the default diagnostics suite.
- Return predictable structured payloads with explicit status semantics (`success`, `warning`, `info`, `error`).
- Provide strong handshake semantics for frontend rendering + notification behavior.

---

## Authentication / Authorization

- All diagnostics endpoints are under `/admin/*` and require authenticated user context.
- Caller **must** be superadmin (`is_superadmin=true`), otherwise HTTP `403`.

---

## Endpoints

## 1) Run all default diagnostics

`GET /api/v1/admin/diagnostics`

### Response model

```json
{
  "overall_status": "success | warning | info | error",
  "generated_at": "ISO8601",
  "checks": [
    {
      "check_id": "database_connectivity",
      "status": "success | warning | info | error",
      "message": "human-readable summary",
      "duration_ms": 12,
      "details": {"any": "json"}
    }
  ]
}
```

### Current default checks

- `database_connectivity`
- `redis_connectivity`
- `pg_dump_runtime`

`database_connectivity` performs a lightweight `SELECT 1` against the app `DATABASE_URL`.

`pg_dump_runtime` runs `pg_dump --schema-only --no-owner --no-privileges` against
`DIAGNOSTICS_PROBE_DATABASE_URL` and discards stdout (`DEVNULL`) so the system does not store dumps.

### Overall status policy

- `error` if any check returns `error`
- else `warning` if any check returns `warning`
- else `info` if any check returns `info`
- else `success`

---

## 2) Run one specific diagnostic

`GET /api/v1/admin/diagnostics/{check_id}`

### Path param

- `check_id` — one of the registered diagnostic check ids.

### Success response

```json
{
  "check_id": "redis_connectivity",
  "status": "success | warning | info | error",
  "message": "human-readable summary",
  "duration_ms": 4,
  "details": {"any": "json"}
}
```

### Errors

- `404` if check id is unknown
- `403` if caller is not superadmin

---

## Status semantics for frontend

- `success`: healthy, no operator action needed
- `info`: healthy but notable context (e.g., runtime version)
- `warning`: degraded/non-blocking issue, investigate soon
- `error`: failing check, immediate attention required

Recommended UI mapping:

- `success` → green badge
- `info` → blue badge
- `warning` → amber badge
- `error` → red badge

---

## Notification + Toast handshake

Diagnostics are integrated with app notification dispatch:

- If result is `error`:
  - create in-app notification **and** emit toast
- If result is `success`, `warning`, or `info`:
  - emit toast only (no in-app persistence)

This applies to both overview and single-check execution.

---

## Logging + Audit handshake

- Every diagnostic check emits structured logs with `diag=<check_id>`, status, and duration.
- Every diagnostics endpoint call writes an admin audit record:
  - `admin.diagnostics.overview`
  - `admin.diagnostics.single`

---

## Headers / content format

- `Content-Type: application/json`
- No custom response headers are required for diagnostics.

---

## Frontend expectations (strong handshake)

When calling diagnostics endpoints:

1. Always branch rendering by `status` and `overall_status`.
2. Display `duration_ms` for operators.
3. Render `details` in expandable JSON panel.
4. For unknown fields in `details`, preserve and display raw JSON (forward-compatible).
5. Treat HTTP `404` on single-check as configuration mismatch (stale frontend id list).

---

## Extensibility contract

To add a new check:

1. Register a new check id in backend check registry.
2. Ensure deterministic response shape (`check_id`, `status`, `message`, `duration_ms`, `details`).
3. Add it to overview suite if it belongs to baseline health.
4. Keep status semantics consistent with this document.
