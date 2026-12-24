# System Documentation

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
| `GET /` | 60/minute |
| `GET /health` | 60/minute |
| `GET /health/ready` | 30/minute |
| `GET /ready` | 30/minute |
| `GET /metrics` | 30/minute |

Rate-limited requests return `429` with the standard error envelope (`code: "RATE_LIMITED"`) and a `Retry-After` header in seconds. Authenticated callers are counted per user, everyone else per client address. Routes without their own limit share the default of `RATE_LIMIT_DEFAULT` (100/minute), so OpenAPI lists `429` on every operation.

Counters live in Redis and are shared across workers. If Redis is unreachable the limiter keeps serving on per-process counters, logs the outage, and returns to Redis when it answers again, so limits can briefly be looser than documented across workers but requests are never refused because of the limiter backend.

Behind a proxy or CDN, set `RATE_LIMIT_CLIENT_IP_HEADER` (for example `CF-Connecting-IP`, or `X-Forwarded-For` with `RATE_LIMIT_TRUSTED_PROXY_HOPS`) so callers are not counted as one address. Leave it empty when clients connect directly.

---

## GET /

Service identity endpoint. Returns the platform service name, current version, and a short tagline.

### Frontend intent

Optional connectivity smoke test or platform metadata check.

### Authentication

Public. No token required.

### Request

No body. No query parameters.

### Response

Status: `200`

```json
{
  "name": "Calyphant",
  "version": "0.1.0",
  "tagline": "Invisible in visible — no UI, just the data whispering back."
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Service is running and responding. |
| `429` | Rate limit exceeded. |

---

## GET /ready

Kubernetes readiness probe alias for `GET /health/ready`. Validates that the database and Redis are reachable before reporting ready.

### Frontend intent

Infrastructure readiness probe. Not called by the user-facing web frontend.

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

### Backend behavior

- Executes the exact same health checks as `GET /health/ready`.
- Executes `SELECT 1` on the PostgreSQL database session.
- Executes `PING` on Redis.
- Returns `200` if both checks pass, or `503` if any check fails.

### Frontend behavior

Not applicable. Infrastructure-only route.

### Status Codes

| Code | When |
| --- | --- |
| `200` | All dependency checks pass. |
| `429` | Rate limit exceeded (30/minute). |
| `503` | Dependency check failed. |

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

Restricted, not public. With `METRICS_SECRET` set, the caller must send it as the `X-Metrics-Secret` header (a dedicated secret, not the task-pull secret). Without it, production refuses all requests (`403` `METRICS_FORBIDDEN`) so a same-host reverse proxy cannot expose `/metrics` as loopback; in non-production, only direct loopback callers without proxy-forwarding headers (`X-Forwarded-For`, `X-Real-IP`, `Forwarded`) are answered. Any other caller gets `403` with `{"code": "METRICS_FORBIDDEN", "message": "Forbidden"}`.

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
| `403` | Caller is not loopback and did not present the matching `X-Metrics-Secret` (or presented the wrong one). |
| `429` | Rate limit exceeded (30/minute) |

### Error Codes

No error codes. Rate-limited responses use the standard error envelope with `Retry-After` header.

---

## Error Codes

### Domain-Wide Codes

There are no domain-wide error codes for system routes. These endpoints do not use the standard Calyphant error envelope. They return plain JSON (health routes) or plain text (metrics) and do not produce structured error codes.

---

## Changelog

### 2026-12-16 NON-BREAKING

**Changed**
- `GET /metrics` is no longer open to the internet: with `METRICS_SECRET` set it requires the matching `X-Metrics-Secret` header, and without it only loopback callers are answered (other callers get `403`). `GET /health/ready` no longer leaks raw dependency exception text — a failing check reports the fixed string `"error"` and the full exception is logged server-side only.

### 2026-12-04 NON-BREAKING

**Fixed**
- `GET /` example and description listed `status` and `timestamp`; the route returns `name`, `version` and `tagline`.

### 2026-11-19 NON-BREAKING

**Changed**
- Health, readiness and service-identity routes declare response schemas, and the ready routes declare 503. Wire shapes are unchanged.
| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-06-29 | Added | No | Initial documentation for all system endpoints: `GET /health` (60/min), `GET /health/ready` (30/min), `GET /metrics` (30/min). Rate limits added to all system routes. No frontend changes required — these routes are consumed by infrastructure tooling. |
| 2026-11-19 | Changed | No | Rate limiting now runs on an async limiter. `429` responses use the standard error envelope with `code: "RATE_LIMITED"` and `Retry-After`; previously the body was `{"error": "Rate limit exceeded: ..."}` with no `code`. OpenAPI now lists `429` on `/`, `/health`, `/health/ready` and `/ready`. |
