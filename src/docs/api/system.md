# System Documentation

## Isolation Notice

`GET /metrics` is **not** part of the `lib/api/` layer. There is no `getMetrics()` method, no `SystemMetricsResponse` type, and no code path that fetches it through `CalyphantApi`.

`GET /health` and `GET /health/ready`, by contrast, **are** part of `lib/api/` — `SystemApi.getHealth()` and `SystemApi.getReadiness()` on `client.platform.system`. They return real JSON, are cheap to call, and are useful for an admin/status view in the frontend.

### Why `/metrics` was removed from `lib/api/`

Every other route modeled in `lib/api/` — including `/health` and `/health/ready` — returns JSON that fits the `ApiResult<T>` contract. `/metrics` does not:

- It returns Prometheus exposition text (`text/plain`), not JSON — there's no meaningful typed `data` shape for the rest of the app to consume.
- It's registered outside the OpenAPI schema (`include_in_schema=False`) — it isn't a documented, frontend-facing contract at all.
- It's scraped exclusively by Prometheus/monitoring infrastructure, never by frontend code.

Modeling it as `SystemApi.getMetrics()` implied it was a peer of `getHealth()`/`getReadiness()` — a route the frontend might reasonably call. It isn't, and doing so would either lie about its return type or force a special-cased non-JSON branch into an otherwise uniform JSON API layer.

### Where `/metrics` now lives

This document is the sole source of truth for `GET /metrics`. If infra tooling ever needs to call it from within the app, add a small standalone fetch helper outside `lib/api/` (not a method on `SystemApi`) so it isn't mistaken for a JSON domain route.

## Overview

The system domain exposes infrastructure-level endpoints that sit outside every domain router. These routes are mounted directly on the application root — not under `/api/v1` — and require no authentication. The frontend and infrastructure tooling (load balancers, orchestrators, monitoring stacks) use these routes to determine whether the service is alive, whether its dependencies are healthy, and to scrape operational metrics.

### Base URL

```txt
/
```

All routes in this document use the application root. There is no `/api/v1` prefix.

### Authentication

None. All system routes are public and do not require an `Authorization` header. They are designed to be called by infrastructure probes, load balancers, and monitoring scrapers that have no user context.

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Accept` | No | Defaults to `application/json` for health routes, `text/plain` for metrics |

### Rate Limits

| Endpoint | Limit |
| --- | --- |
| `GET /health` | 60/minute |
| `GET /health/ready` | 30/minute |
| `GET /metrics` | 30/minute |

Rate-limited requests return `429` with the standard error envelope and a `Retry-After` header.

---

## GET /health

Basic liveness check. Returns a fixed response confirming the process is running and accepting HTTP connections. Load balancers and container orchestrators should use this for liveness probes.

### Frontend intent

The frontend does not call this route. It exists for infrastructure tooling.

### Authentication

Public. No token required.

### Request

No body. No query parameters.

### Response

Status: `200`

The response confirms the process is alive and reports the current environment.

```json
{
  "status": "ok",
  "env": "production"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | Always `"ok"` when the endpoint responds |
| `env` | string | One of: `development`, `staging`, `production` |

### Backend behavior

- Returns immediately with no dependency checks.
- No database, Redis, or external service calls.
- If this endpoint does not respond, the process is down.

### Frontend behavior

Not applicable. Infrastructure-only route.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Process is alive and accepting requests |
| `429` | Rate limit exceeded (60/minute) |

### Error Codes

No error codes. If the process is down, the connection will fail before any response is returned. Rate-limited responses use the standard error envelope with `Retry-After` header.

---

## GET /health/ready

Readiness check with dependency verification. Validates that the database and Redis are reachable before reporting the service as ready to accept traffic. Kubernetes readiness probes, rolling deploys, and startup sequencing should use this endpoint.

### Frontend intent

The frontend does not call this route directly. Monitoring dashboards or admin panels may surface the readiness status.

### Authentication

Public. No token required.

### Request

No body. No query parameters.

### Response

Status: `200` when all dependencies are healthy, `503` when any dependency is degraded.

**Healthy response:**

```json
{
  "status": "ok",
  "checks": {
    "database": "ok",
    "redis": "ok"
  },
  "version": "0.1.0",
  "environment": "production"
}
```

**Degraded response:**

```json
{
  "status": "degraded",
  "checks": {
    "database": "ok",
    "redis": "error: Connection refused"
  },
  "version": "0.1.0",
  "environment": "production"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | `"ok"` when all checks pass, `"degraded"` when any check fails |
| `checks` | object | Key-value map of dependency name to status string |
| `checks.database` | string | `"ok"` or `"error: <message>"` — tests `SELECT 1` against the platform database |
| `checks.redis` | string | `"ok"` or `"error: <message>"` — tests `PING` against the Redis instance |
| `version` | string | Application version from `pyproject.toml` or package metadata |
| `environment` | string | One of: `development`, `staging`, `production` |

### Backend behavior

- Opens a session from the platform database session factory and executes `SELECT 1`.
- Acquires the Redis client and sends `PING`.
- Each check is independent — if one fails, the other still runs.
- If the database session factory was never initialized (startup failure), the database check fails immediately.
- Returns `503` with `"degraded"` status if any check reports an error. The response body still contains the full check map so the caller can identify which dependency is down.

### Frontend behavior

Not applicable. Infrastructure-only route. If surfaced in an admin dashboard, display the `checks` map and highlight any non-`"ok"` values.

### Status Codes

| Code | When |
| --- | --- |
| `200` | All dependency checks pass |
| `429` | Rate limit exceeded (30/minute) |
| `503` | One or more dependency checks failed — service is not ready to accept traffic |

### Error Codes

No structured error codes. Dependency failure details are embedded in the `checks` map values as free-text strings prefixed with `"error: "`. Rate-limited responses use the standard error envelope with `Retry-After` header.

---

## GET /metrics

Prometheus-compatible metrics endpoint. Returns all registered application metrics in the Prometheus exposition format. This endpoint is excluded from the OpenAPI schema (`include_in_schema=False`).

### Frontend intent

The frontend does not call this route. Prometheus scrapers and monitoring infrastructure consume it.

### Authentication

Public. No token required.

### Request

No body. No query parameters.

### Response

Status: `200`

Content-Type: `text/plain; version=0.0.4; charset=utf-8` (Prometheus exposition format) when `prometheus_client` is installed.

```txt
# HELP http_requests_total Total HTTP requests
# TYPE http_requests_total counter
http_requests_total{method="GET",endpoint="/health"} 42.0
...
```

If `prometheus_client` is not installed, returns a plain text fallback:

```txt
# prometheus_client not installed
```

| Scenario | Content-Type | Body |
| --- | --- | --- |
| `prometheus_client` available | `text/plain; version=0.0.4; charset=utf-8` | Prometheus exposition format output |
| `prometheus_client` not available | `text/plain` | `# prometheus_client not installed` |

### Backend behavior

- Calls `prometheus_client.generate_latest()` to serialize all registered metrics.
- No database or Redis calls.
- If the Prometheus library is not installed, returns a stub response — does not error.

### Frontend behavior

Not applicable. Infrastructure-only route.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Always — even when Prometheus is not installed |
| `429` | Rate limit exceeded (30/minute) |

### Error Codes

No error codes. Rate-limited responses use the standard error envelope with `Retry-After` header.

---

## Error Codes

### Domain-Wide Codes

There are no domain-wide error codes for system routes. These endpoints do not use the standard Calyphant error envelope. They return plain JSON (health routes) or plain text (metrics) and do not produce structured error codes.

---

## Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-07-03 | Removed | Yes (internal) | Removed `getMetrics()` and `SystemMetricsResponse` from `lib/api/`. `/metrics` returns Prometheus exposition text, not JSON, is excluded from the OpenAPI schema, and is only ever scraped by monitoring infrastructure — it doesn't belong modeled as a domain API method. `SystemApi.getHealth()` and `SystemApi.getReadiness()` are unaffected and remain on `client.platform.system`. This doc remains the source of truth for `/metrics`. |
| 2026-06-29 | Added | No | Initial documentation for all system endpoints: `GET /health` (60/min), `GET /health/ready` (30/min), `GET /metrics` (30/min). Rate limits added to all system routes. No frontend changes required — these routes are consumed by infrastructure tooling. |
