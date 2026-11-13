# API Layer Gap Report — Monitoring

**Doc version:** 2026-06-29 changelog entry in `src/docs/api/monitoring.md`  
**Audit date:** 2026-06-29

## MISSING (implemented)

- [x] `GET /{connection_id}/overview` — `MonitoringApi.getOverview()`
- [x] `GET /{connection_id}/tables` — `MonitoringApi.listTables()`
- [x] `GET /{connection_id}/indexes` — `MonitoringApi.listIndexes()`
- [x] `GET /{connection_id}/queries` — `MonitoringApi.listQueries()`
- [x] `GET /{connection_id}/locks` — `MonitoringApi.listLocks()`
- [x] `GET /{connection_id}/connections` — `MonitoringApi.getConnections()`
- [x] `GET /{connection_id}/cache` — `MonitoringApi.getCache()`
- [x] `GET /{connection_id}/bloat` — `MonitoringApi.listBloat()`
- [x] `GET /{connection_id}/replication` — `MonitoringApi.listReplication()`
- [x] `GET /{connection_id}/xid` — `MonitoringApi.getXid()`
- [x] `GET /{connection_id}/vacuum` — `MonitoringApi.listVacuum()`
- [x] `GET /{connection_id}/transactions` — `MonitoringApi.listTransactions()`
- [x] `GET /{connection_id}/seq-scans` — `MonitoringApi.listSeqScans()`
- [x] `GET /{connection_id}/checkpoints` — `MonitoringApi.getCheckpoints()`
- [x] `GET /{connection_id}/temp-files` — `MonitoringApi.getTempFiles()`
- [x] `GET /{connection_id}/health-report` — `MonitoringApi.getHealthReport()`
- [x] `GET /{connection_id}/history` — `MonitoringApi.getHistory()`
- [x] `POST /{connection_id}/recommendations` — `MonitoringApi.createRecommendations()`
- [x] `POST /{connection_id}/recommendations/apply` — `MonitoringApi.applyRecommendation()`

## REQUEST MISMATCH (updated)

- [x] Typed documented query params:
  - `schema_name` for tables, indexes, bloat, vacuum, seq-scans, health-report, and recommendations.
  - `min_ms` and `limit` for queries.
  - `hours` for history.
  - `min_ms` for recommendations.
- [x] Typed documented apply body as `MonitoringApplyRecommendationRequest` with `sql`, `label`, and optional `apply_immediately`.

## RESPONSE MISMATCH (updated)

- [x] Added typed response shapes for overview, all restricted metric envelopes, health report, history, recommendations, and both documented apply response variants.
- [x] Modeled insufficient privilege metric responses with `MonitoringRestrictedEnvelope<T>` where `data` can be `null`, `restricted` is explicit, and restriction metadata is available.
- [x] Modeled `recommendations/apply` success and syntax-validation-failure as a discriminated union on `syntax_valid`.

## ERROR HANDLING GAP (completed at API boundary)

- [x] Added `MonitoringErrorCode` for every documented monitoring code:
  - `HTTP_ERROR`
  - `INSUFFICIENT_PRIVILEGES`
  - `APPLY_LOCK_CONTENTION`
  - `RATE_LIMITED`
  - `VALIDATION_ERROR`
- [x] All API functions return the shared `ApiResult<T>` envelope so callers receive normalized failures from `src/lib/api/errors.ts` without inspecting raw `Response` objects.

## LEGACY (deleted)

- [x] No legacy monitoring functions existed. The previous `src/lib/api/platform/monitoring.ts` file contained only a placeholder comment.

## COMPLIANT

- [x] Every documented route is implemented exactly once in `MonitoringApi`.
- [x] `connection_id` is encoded at the path boundary with `encodeURIComponent`.
- [x] All routes support explicit token injection and default authenticated token lookup via `auth: token === undefined`.
- [x] Query strings are built with `URLSearchParams` and omit nullish/empty values.
- [x] Monitoring is registered on `createCalyphantApi().platform.monitoring` and exported from the public API barrel.
- [x] `scripts/test-monitoring-domain-contract.mjs` statically verifies route coverage, type coverage, documented error codes, API registration, auth behavior, and expected statuses.
