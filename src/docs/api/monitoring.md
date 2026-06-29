# Monitoring Documentation

## Overview

The monitoring domain provides real-time database health metrics, diagnostic evaluation, AI-powered index recommendations, and historical trend tracking for connected PostgreSQL databases. It queries system catalogs (`pg_stat_*`, `pg_class`, `pg_locks`, `pg_stat_statements`) to surface performance, storage, connection, maintenance, and replication health — then evaluates those metrics against known PostgreSQL best-practice thresholds to produce severity-classified findings with actionable remediation.

All metrics are point-in-time snapshots of the user's connected database, not Calyphant's own infrastructure. For Business+ workspaces, health reports are automatically collected every 15 minutes and stored for 30-day trend visualization.

### Base URL

```txt
/api/v1/monitoring
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. Share-link guests are rejected on all routes with HTTP 403.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Tier Gating

| Feature | Minimum Plan | What is blocked |
| --- | --- | --- |
| Individual metric endpoints (overview, tables, indexes, etc.) | Team | Explorer users get 403 with upgrade prompt |
| Health report, history, AI recommendations | Business | Team users get 403 with upgrade prompt |
| Automatic snapshot collection (background) | Business | Only dispatched for business/enterprise subscriptions |
| Share-link access | Blocked | All monitoring endpoints return 403 for share-link tokens |

### Authorization Matrix

| Route | Minimum Plan | Share-Link |
| --- | --- | --- |
| `GET /{id}/overview` | Team | Blocked |
| `GET /{id}/tables` | Team | Blocked |
| `GET /{id}/indexes` | Team | Blocked |
| `GET /{id}/queries` | Team | Blocked |
| `GET /{id}/locks` | Team | Blocked |
| `GET /{id}/connections` | Team | Blocked |
| `GET /{id}/cache` | Team | Blocked |
| `GET /{id}/bloat` | Team | Blocked |
| `GET /{id}/replication` | Team | Blocked |
| `GET /{id}/xid` | Team | Blocked |
| `GET /{id}/vacuum` | Team | Blocked |
| `GET /{id}/transactions` | Team | Blocked |
| `GET /{id}/seq-scans` | Team | Blocked |
| `GET /{id}/checkpoints` | Team | Blocked |
| `GET /{id}/temp-files` | Team | Blocked |
| `GET /{id}/health-report` | Business | Blocked |
| `GET /{id}/history` | Business | Blocked |
| `POST /{id}/recommendations` | Business | Blocked |
| `POST /{id}/recommendations/apply` | Business | Blocked |

### Privilege Handling

Monitoring queries require the `pg_monitor` role or superuser on the target database. When the connected role has insufficient privileges, endpoints return a restricted envelope instead of failing:

```json
{
  "data": null,
  "restricted": true,
  "restriction_message": "Cannot read connection statistics.",
  "required_role": "pg_monitor"
}
```

The frontend should show the restriction message and prompt the user to grant `pg_monitor` to their database role.

### Rate Limits

| Endpoint group | Limit |
| --- | --- |
| Overview, connections, transactions | 30/minute |
| Tables, indexes, queries, locks, cache, replication, xid, seq-scans, checkpoints, temp-files | 20/minute |
| Bloat, vacuum | 10/minute |
| Health report | 10/minute |
| History | 20/minute |
| AI recommendations (generate) | 3/minute |
| AI recommendations (apply) | None (no rate limit) |

### Error Codes

Most monitoring errors are returned as plain `HTTPException` responses. The error handler maps these to a standard envelope with `"code": "HTTP_ERROR"` unless the detail is a structured dict containing a `code` key. Only `INSUFFICIENT_PRIVILEGES` and `APPLY_LOCK_CONTENTION` use structured error codes.

| Code | HTTP | When |
| --- | --- | --- |
| `HTTP_ERROR` | 403 | No workspace context in token (message: "Workspace context is required.") |
| `HTTP_ERROR` | 403 | Plan does not include monitoring (message: "Monitoring requires a Team plan or higher...") |
| `HTTP_ERROR` | 403 | Plan does not include advanced monitoring (message: "Health reports, AI recommendations, and historical snapshots require a Business plan or higher.") |
| `HTTP_ERROR` | 403 | Share-link token used on monitoring endpoint (message: "Monitoring is not available via share links.") |
| `HTTP_ERROR` | 404 | Connection ID does not exist or does not belong to workspace (message: "Connection not found.") |
| `HTTP_ERROR` | 503 | Target database is offline or unreachable (message: "Could not reach the target database...") |
| `INSUFFICIENT_PRIVILEGES` | 403 | Connected role lacks DDL privileges (apply recommendation) |
| `APPLY_LOCK_CONTENTION` | 409 | Another migration is already applying for this connection |
| `RATE_LIMITED` | 429 | Rate limit exceeded for this endpoint |
| `VALIDATION_ERROR` | 422 | Request body failed Pydantic validation |

### Visualization Guide

Every endpoint returns data shaped for direct chart binding — no frontend transformation, no threshold computation, no re-sorting required.

#### Health Report (primary dashboard endpoint)

| Response field | Chart type | How to render |
| --- | --- | --- |
| `gauges` | Gauge / arc cards | Each gauge has `value`, `threshold_warning`, `threshold_critical`, `range_min`, `range_max`. Render arc with green zone (healthy), yellow zone (warning→critical), red zone (past critical). Use `display` as the formatted label |
| `status_counts` | Donut / pie chart | Segments: `healthy` (green), `warning` (yellow), `critical` (red), `unknown` (gray). Values are counts |
| `category_scores` | Radar / spider chart | 5 axes: Storage, Performance, Connections, Maintenance, Replication. Each `score` is 0-100. Categories with `metric_count: 0` are unknown — render as dashed/gray axis |
| `score` | Single number card | Large centered 0-100 number. Color from `overall_status`: healthy=green, warning=yellow, critical=red |
| `findings` | Alert list / panel | Severity-colored rows (critical first). Each row has `title`, expandable `detail`, `remediation` text, and optional `sql_hint` in a code block |

#### Individual metric endpoints

| Endpoint | Chart type | Data key | Rendering notes |
| --- | --- | --- | --- |
| `GET /tables` | Horizontal bar chart | `data[].total_bytes` | Bars labeled by `table_name`, sorted by size desc |
| `GET /indexes` | Sortable table with heat | `data[].scans` | Flag `is_unused && !is_primary` rows with red badge. Sort by scans asc |
| `GET /queries` | Sortable table | `data[].avg_ms` | Highlight rows where `cache_hit_pct < 95`. Sort by `avg_ms` desc |
| `GET /locks` | Table | `data[].granted` | Highlight blocked rows (`granted: false`) in red. Show `duration` column |
| `GET /connections` | Stacked bar or donut | `data.{active,idle,idle_in_transaction,waiting_on_lock}` | Segments by state. Draw max line at `max_connections` |
| `GET /cache` | Two gauge cards | `data.table_cache_hit_ratio`, `data.index_cache_hit_ratio` | Same arc style as health report gauges. Green above 99%, yellow 95-99%, red below 95% |
| `GET /bloat` | Bar chart | `data[].bloat_ratio_pct` | Color bars: green < 5%, yellow 5-20%, red > 20%. Label with `tablename` |
| `GET /replication` | Gauge card per replica | `data[].replay_lag_seconds` | Only render section if array is non-empty. Green < 10s, yellow 10-60s, red > 60s |
| `GET /xid` | Gauge card | `data.xid_percent_used` | 0-100% scale. Red zone above 75% |
| `GET /vacuum` | Table with time column | `data[].dead_ratio_pct`, `data[].last_autovacuum` | Flag null `last_autovacuum` with warning icon. Sort by `dead_ratio_pct` desc |
| `GET /transactions` | Table | `data[].txn_duration_seconds` | Highlight rows > 300s yellow, > 900s red. Query text is truncated to 200 chars |
| `GET /seq-scans` | Bar chart | `data[].seq_scan_ratio_pct` | Only tables > 1000 rows. Color: green < 50%, yellow 50-80%, red > 80% |
| `GET /checkpoints` | Gauge card | `data.requested_checkpoint_pct` | Green < 50%, yellow 50-80%, red > 80% |
| `GET /temp-files` | Number card | `data.temp_bytes` | Show formatted `temp_size`. Non-zero = queries spilling to disk |
| `GET /history` | Line / sparkline chart | `trend[].{t, score, status}` | X: time, Y: score 0-100. Color-code points by `status`. If `truncated: true`, show indicator |

---

## GET /{connection_id}/overview

Database-level summary: size, connection count, table/index count, cache hit ratio, and PostgreSQL version.

### Frontend intent

Call on monitoring dashboard load. Powers the top-level summary cards (database size, active connections, cache hit ratio). If `monitoring_available` is false, show the restriction message and prompt for `pg_monitor` role.

### Response

Status: `200`

```json
{
  "total_size": "1.2 GB",
  "total_bytes": 1288490188,
  "active_connections": 5,
  "total_connections": 12,
  "max_connections": 100,
  "tables": 24,
  "indexes": 47,
  "cache_hit_ratio": 99.52,
  "database_name": "myapp_production",
  "pg_version": "PostgreSQL 16.1 on x86_64-pc-linux-gnu",
  "monitoring_available": true,
  "restricted_features": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `total_bytes` | integer | Raw byte count for charts |
| `cache_hit_ratio` | float | Percentage, 0-100. Below 95 is concerning |
| `monitoring_available` | boolean | False when pg_monitor role is missing |
| `restricted_features` | string[] | Which stats are unavailable |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may include restricted fields) |
| `403` | Tier insufficient or share-link |
| `404` | Connection not found |
| `503` | Target database unreachable |

---

## GET /{connection_id}/tables

Table sizes, row estimates, and XID age for all tables in the specified schema.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema |

### Response

Status: `200`

```json
{
  "data": [
    {
      "table_name": "users",
      "total_size": "256 MB",
      "table_size": "200 MB",
      "index_size": "56 MB",
      "total_bytes": 268435456,
      "row_estimate": 1500000,
      "has_indexes": true,
      "xid_age": 45000000
    }
  ],
  "restricted": false,
  "restriction_message": null,
  "required_role": null
}
```

### Frontend intent

Powers the table size bar chart. Sort by `total_bytes` descending. Flag tables where `xid_age` exceeds 200,000,000 (XID wraparound risk).

---

## GET /{connection_id}/indexes

Index usage statistics: scans, tuples read, size, and unused index detection.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema |

### Response

Status: `200`

```json
{
  "data": [
    {
      "index_name": "idx_users_email",
      "table_name": "users",
      "size": "12 MB",
      "size_bytes": 12582912,
      "scans": 45230,
      "tuples_read": 892000,
      "tuples_fetched": 891500,
      "is_unique": true,
      "is_primary": false,
      "is_unused": false
    }
  ],
  "restricted": false
}
```

### Frontend intent

Show index usage table sorted by scans ascending. Highlight rows where `is_unused` is true and `is_primary` is false — these are candidates for removal.

---

## GET /{connection_id}/queries

Slow queries from `pg_stat_statements`, ranked by average execution time.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `min_ms` | query float | `100.0` | | Minimum average duration to include |
| `limit` | query int | `20` | max 100 | Number of queries to return |

### Response

Status: `200`

```json
{
  "data": [
    {
      "query": "SELECT * FROM orders WHERE user_id = $1",
      "calls": 15000,
      "avg_ms": 245.50,
      "total_ms": 3682500.00,
      "min_ms": 12.30,
      "max_ms": 1200.00,
      "rows": 45000,
      "shared_blks_hit": 500000,
      "shared_blks_read": 2500,
      "cache_hit_pct": 99.50
    }
  ],
  "restricted": false
}
```

### Frontend intent

Display as a table sorted by `avg_ms` descending. Queries with `cache_hit_pct` below 95 should be flagged. If `restricted` is true, show message that `pg_stat_statements` extension is not installed.

---

## GET /{connection_id}/locks

Active database locks with wait events and durations.

### Response

Status: `200`

```json
{
  "data": [
    {
      "pid": 12345,
      "mode": "AccessExclusiveLock",
      "granted": false,
      "locktype": "relation",
      "table_name": "users",
      "query": "ALTER TABLE users ADD COLUMN ...",
      "state": "active",
      "duration": "00:02:15",
      "wait_event_type": "Lock",
      "wait_event": "relation"
    }
  ],
  "restricted": false
}
```

### Frontend intent

Show blocked locks (where `granted` is false) prominently. Display `duration` to identify long-held locks. Limit: 50 rows.

---

## GET /{connection_id}/connections

Connection state breakdown: active, idle, idle-in-transaction, waiting on locks.

### Response

Status: `200`

```json
{
  "data": {
    "active": 5,
    "idle": 12,
    "idle_in_transaction": 1,
    "waiting_on_lock": 0,
    "total": 18,
    "max_connections": 100
  },
  "restricted": false
}
```

### Frontend intent

Powers the connection utilization gauge. Calculate utilization as `total / max_connections * 100`. Above 70% is warning, above 85% is critical. Flag `idle_in_transaction` > 0 as it blocks vacuum.

---

## GET /{connection_id}/cache

Buffer cache hit ratios for tables and indexes.

### Response

Status: `200`

```json
{
  "data": {
    "heap_read": 15000,
    "heap_hit": 4500000,
    "table_cache_hit_ratio": 99.6700,
    "idx_read": 800,
    "idx_hit": 2000000,
    "index_cache_hit_ratio": 99.9600
  },
  "restricted": false
}
```

### Frontend intent

Display as two gauges. Both ratios should be above 99% for a well-tuned database. Below 95% is a concern — suggest increasing `shared_buffers`.

---

## GET /{connection_id}/bloat

Dead tuple ratio per table — indicates bloat accumulation and vacuum effectiveness.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema |

### Response

Status: `200`

```json
{
  "data": [
    {
      "schemaname": "public",
      "tablename": "events",
      "total_size": "2.1 GB",
      "total_bytes": 2254857830,
      "n_live_tup": 5000000,
      "n_dead_tup": 250000,
      "bloat_ratio_pct": 4.76,
      "last_autovacuum": "2026-06-27T03:15:00Z",
      "last_autoanalyze": "2026-06-27T03:15:00Z"
    }
  ],
  "restricted": false
}
```

### Frontend intent

Show as a bar chart sorted by `bloat_ratio_pct` descending. Above 5% is warning, above 20% is critical. If `last_autovacuum` is null, flag that autovacuum has never run on this table. Limit: 20 rows.

---

## GET /{connection_id}/replication

Replication lag for all connected replicas.

### Response

Status: `200`

```json
{
  "data": [
    {
      "client_addr": "10.0.0.2",
      "application_name": "replica1",
      "state": "streaming",
      "sent_lsn": "0/1A000000",
      "replay_lsn": "0/19F00000",
      "replay_lag_seconds": 2.50,
      "write_lag_seconds": 0.10,
      "flush_lag_seconds": 0.20
    }
  ],
  "restricted": false
}
```

### Frontend intent

Only show replication section if `data` array is non-empty. Display `replay_lag_seconds` as a gauge per replica. Above 10s is warning, above 60s is critical.

---

## GET /{connection_id}/xid

Transaction ID (XID) wraparound proximity. XID wraparound forces a protective database shutdown — this is a top-5 PostgreSQL failure mode.

### Response

Status: `200`

```json
{
  "data": {
    "datname": "myapp_production",
    "xid_age": 450000000,
    "xid_percent_used": 20.95,
    "xids_remaining": 1697483647
  },
  "restricted": false
}
```

### Frontend intent

Display `xid_percent_used` as a gauge (0-100%). Above 50% is warning, above 75% is critical. At critical levels, show remediation: "Run VACUUM FREEZE immediately."

---

## GET /{connection_id}/vacuum

Vacuum health per table: dead tuple counts, autovacuum timestamps, and vacuum run counts.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema |

### Response

Status: `200`

```json
{
  "data": [
    {
      "schemaname": "public",
      "tablename": "orders",
      "n_live_tup": 100000,
      "n_dead_tup": 15000,
      "dead_ratio_pct": 13.04,
      "last_vacuum": null,
      "last_autovacuum": "2026-06-27T03:15:00Z",
      "last_analyze": null,
      "last_autoanalyze": "2026-06-27T03:15:00Z",
      "vacuum_count": 0,
      "autovacuum_count": 5,
      "autoanalyze_count": 10
    }
  ],
  "restricted": false
}
```

### Frontend intent

Sort by `dead_ratio_pct` descending. Tables with high dead ratio and null `last_autovacuum` need attention. Limit: 20 rows.

---

## GET /{connection_id}/transactions

Long-running transactions that may block vacuum and cause bloat.

### Response

Status: `200`

```json
{
  "data": [
    {
      "pid": 1234,
      "usename": "app_user",
      "application_name": "web",
      "state": "active",
      "txn_duration_seconds": 600.5,
      "query_duration_seconds": 300.2,
      "query": "SELECT * FROM large_table WHERE ...",
      "wait_event_type": null,
      "wait_event": null
    }
  ],
  "restricted": false
}
```

### Frontend intent

Show transactions sorted by `txn_duration_seconds` descending. Above 5 minutes is warning, above 15 minutes is critical. Query text is truncated to 200 characters. Limit: 20 rows.

---

## GET /{connection_id}/seq-scans

Sequential scan ratio per table. Only includes tables with more than 1,000 rows — small tables are expected to seq scan.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema |

### Response

Status: `200`

```json
{
  "data": [
    {
      "schemaname": "public",
      "tablename": "events",
      "seq_scan": 1000,
      "seq_tup_read": 50000000,
      "idx_scan": 200,
      "idx_tup_fetch": 10000,
      "n_live_tup": 5000000,
      "seq_scan_ratio_pct": 83.33
    }
  ],
  "restricted": false
}
```

### Frontend intent

Tables with `seq_scan_ratio_pct` above 50% on large tables likely need indexes. Sort by `seq_tup_read` descending. Limit: 20 rows.

---

## GET /{connection_id}/checkpoints

Checkpoint frequency and I/O statistics from `pg_stat_bgwriter`.

### Response

Status: `200`

```json
{
  "data": {
    "checkpoints_timed": 1000,
    "checkpoints_req": 50,
    "requested_checkpoint_pct": 4.76,
    "checkpoint_write_seconds": 12.50,
    "checkpoint_sync_seconds": 1.20,
    "buffers_checkpoint": 500000,
    "buffers_clean": 10000,
    "buffers_backend": 5000
  },
  "restricted": false
}
```

### Frontend intent

Display `requested_checkpoint_pct` as a gauge. Above 50% means checkpoints are being forced by WAL pressure — suggest increasing `max_wal_size`. High `buffers_backend` relative to `buffers_checkpoint` indicates backends are doing their own writes (bad for performance).

---

## GET /{connection_id}/temp-files

Temporary file usage from `pg_stat_database` — indicates queries spilling to disk.

### Response

Status: `200`

```json
{
  "data": {
    "temp_files": 100,
    "temp_size": "512 MB",
    "temp_bytes": 536870912,
    "blk_read_time": 1500.0,
    "blk_write_time": 800.0,
    "deadlocks": 0,
    "conflicts": 0
  },
  "restricted": false
}
```

### Frontend intent

Display `temp_bytes` as a formatted size. Non-zero `temp_files` suggests `work_mem` may be too low for the workload. `deadlocks` > 0 is always worth flagging.

---

## GET /{connection_id}/health-report `[Business+]`

Unified health dashboard payload. Runs all collectors, evaluates against thresholds, and returns chart-ready data in one call. Compares database size against the most recent snapshot to detect rapid growth.

### Frontend intent

This is the primary monitoring endpoint. Call it to render the full health dashboard: gauge cards, radar chart, alert panel, and status donut. Individual metric endpoints exist for drill-down, but this endpoint provides the complete picture.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema for table-level metrics |

### Response

Status: `200`

```json
{
  "overall_status": "warning",
  "score": 78,
  "gauges": [
    {
      "label": "Cache Hit Ratio",
      "value": 97.5,
      "unit": "percent",
      "status": "warning",
      "display": "97.5%",
      "threshold_warning": 99.0,
      "threshold_critical": 95.0,
      "range_min": 0,
      "range_max": 100
    },
    {
      "label": "Database Size",
      "value": 1288490188,
      "unit": "bytes",
      "status": "healthy",
      "display": "1.2 GB",
      "threshold_warning": null,
      "threshold_critical": null,
      "range_min": 0,
      "range_max": 2576980376
    }
  ],
  "findings": [
    {
      "metric": "Cache Hit Ratio",
      "status": "warning",
      "title": "Cache Hit Ratio: 97.5%",
      "detail": "Cache Hit Ratio is 97.5%, above threshold.",
      "remediation": "Increase shared_buffers (target ~25% of RAM). Investigate queries causing excessive disk reads.",
      "sql_hint": "SHOW shared_buffers;"
    }
  ],
  "category_scores": [
    { "category": "Storage", "score": 85, "status": "warning", "metric_count": 3 },
    { "category": "Performance", "score": 100, "status": "healthy", "metric_count": 3 },
    { "category": "Connections", "score": 100, "status": "healthy", "metric_count": 2 },
    { "category": "Maintenance", "score": 100, "status": "healthy", "metric_count": 2 },
    { "category": "Replication", "score": 100, "status": "unknown", "metric_count": 0 }
  ],
  "status_counts": { "healthy": 8, "warning": 1, "critical": 0, "unknown": 0 },
  "collected_at": "2026-06-27T08:30:00Z",
  "connection_id": "abc-123",
  "pg_version": "PostgreSQL 16.1 on x86_64-pc-linux-gnu"
}
```

### Visualization mapping

| Response field | Chart type | Notes |
| --- | --- | --- |
| `gauges` | Gauge / number cards | Each gauge has `threshold_warning`, `threshold_critical`, and `range_min`/`range_max` for color zones |
| `findings` | Alert panel / list | Sorted by severity (critical first). Only non-healthy metrics appear. Each has `remediation` text and optional `sql_hint` |
| `category_scores` | Radar / spider chart | 5 categories, each 0-100. Categories with `metric_count: 0` had no data (show as unknown) |
| `status_counts` | Donut / pie chart | Healthy/warning/critical/unknown counts |
| `score` | Single number | Overall health 0-100 |

### Gauge metrics included

| Gauge label | Unit | Threshold (warning / critical) | Direction |
| --- | --- | --- | --- |
| Database Size | bytes | None (growth-rate based) | — |
| Cache Hit Ratio | percent | 99% / 95% | Below is bad |
| Connection Utilization | percent | 70% / 85% | Above is bad |
| Index Cache Hit Ratio | percent | 99% / 95% | Below is bad |
| Worst Dead Tuple Ratio | percent | 5% / 20% | Above is bad |
| XID Usage | percent | 50% / 75% | Above is bad |
| Longest Transaction | seconds | 300s / 900s | Above is bad |
| Worst Seq Scan Ratio | percent | 50% / 80% | Above is bad |
| Replication Lag | seconds | 10s / 60s | Above is bad (only if replicas exist) |
| Forced Checkpoint Ratio | percent | 50% / 80% | Above is bad |
| Temp Disk Usage | bytes | 10MB / 100MB | Above is bad |

### Backend behavior

1. Acquires pooled connection to target database with 10s statement timeout.
2. Runs all 15 collectors sequentially on one connection. Total timeout: 30 seconds. If timeout fires, returns partial results.
3. Individual collector failures are isolated — failed collectors return restricted envelope, others continue.
4. Fetches most recent snapshot from `monitoring_snapshots` to compute database size growth rate.
5. Evaluator applies thresholds (pure CPU, no I/O), produces gauges, findings, and category scores.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may include restricted gauges if privileges are limited) |
| `403` | Plan is below Business, or share-link token |
| `404` | Connection not found |
| `503` | Target database unreachable |

---

## GET /{connection_id}/history `[Business+]`

Historical health snapshots for trend visualization. Returns score and status over time.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `hours` | query int | `24` | 1-720 | How far back to look |

### Response

Status: `200`

```json
{
  "connection_id": "abc-123",
  "snapshots": [
    {
      "id": "snap-uuid",
      "overall_status": "healthy",
      "score": 95,
      "collected_at": "2026-06-27T08:00:00Z",
      "finding_count": 0
    }
  ],
  "trend": [
    { "t": "2026-06-27T08:00:00Z", "score": 95, "status": "healthy" },
    { "t": "2026-06-27T08:15:00Z", "score": 92, "status": "warning" }
  ],
  "hours": 24,
  "count": 96,
  "truncated": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `trend` | array | Chart-ready: `t` (ISO timestamp), `score` (0-100), `status`. Use for sparkline/line charts |
| `truncated` | boolean | True if more snapshots exist than the 200-row limit. Reduce `hours` for full resolution |
| `count` | integer | Number of snapshots returned |

### Frontend intent

Use `trend` array directly for line chart rendering. Each point is 15 minutes apart. If `truncated` is true, show indicator that the time range exceeds available resolution.

### Backend behavior

- Queries `monitoring_snapshots` table filtered by `connection_id`, `workspace_id`, and `collected_at >= now - hours`.
- Sorted ascending by time. Maximum 200 rows.
- Snapshots are collected automatically every 15 minutes by a background Celery task for Business+ workspaces.
- 30-day retention. Snapshots older than 30 days are purged daily. Snapshots from downgraded workspaces are also purged.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may return empty arrays if no snapshots exist yet) |
| `403` | Plan is below Business, or share-link token |
| `404` | Connection not found |
| `503` | Target database unreachable |

---

## POST /{connection_id}/recommendations `[Business+]`

AI-powered index recommendations. Analyzes slow queries, schema structure, existing indexes, and unused indexes to suggest `CREATE INDEX` statements.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema |
| `min_ms` | query float | `100.0` | Minimum average query duration to consider |

### Response

Status: `200`

```json
{
  "connection_id": "abc-123",
  "schema": "public",
  "recommendation_count": 2,
  "recommendations": [
    {
      "title": "Add index on orders.user_id",
      "reason": "Slow query averaging 245ms uses user_id in WHERE clause without index",
      "impact": "high",
      "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_id ON public.orders(user_id);",
      "table": "orders",
      "affected_queries": ["SELECT * FROM orders WHERE user_id = $1"]
    }
  ],
  "note": "Use POST /monitoring/{connection_id}/recommendations/apply to create a migration from any recommendation."
}
```

### Frontend intent

Display recommendations as cards sorted by `impact` (high > medium > low). Each card shows the title, reason, and a "Apply" button. The SQL is directly executable — show it in a code block. The "Apply" button calls the apply endpoint.

### Backend behavior

- Rate limited to 3 requests per minute.
- Gathers slow queries, schema context, existing indexes, and unused indexes from the target database.
- Sends context to AI provider (Claude) with a structured prompt. Maximum 8 recommendations.
- AI output is parsed as JSON. Invalid JSON returns empty array, does not error.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may return empty recommendations array) |
| `403` | Plan is below Business, share-link token, or no workspace context |
| `404` | Connection not found |
| `500` | AI provider error (message: "Recommendation generation failed. Try again later.") or AI returned unparseable output |
| `503` | Target database unreachable |

---

## POST /{connection_id}/recommendations/apply `[Business+]`

Apply a recommendation as a tracked migration. Optionally execute immediately.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `sql` | string | Yes | Must be valid DDL | The SQL from the recommendation |
| `label` | string | Yes | | Human-readable label for the migration |
| `apply_immediately` | boolean | No | Default: false | If true, execute the SQL immediately after creating the migration record |

```json
{
  "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_id ON public.orders(user_id);",
  "label": "Add index on orders.user_id",
  "apply_immediately": true
}
```

### Response

Status: `200`

```json
{
  "migration_id": "mig-uuid",
  "version": "20260627083000",
  "label": "Add index on orders.user_id",
  "sql": "CREATE INDEX CONCURRENTLY idx_orders_user_id ON public.orders(user_id);",
  "syntax_valid": true,
  "applied": true,
  "apply_error": null,
  "message": "Migration 20260627083000 applied successfully."
}
```

### Response (syntax validation failed)

When the SQL fails dry-run validation, the endpoint returns `200` with a different shape — the migration record is still created but not applied:

```json
{
  "migration_id": "mig-uuid",
  "applied": false,
  "syntax_valid": false,
  "error": "SQL validation failed: <validation_error>.",
  "version": "20260627083000"
}
```

Note: this response does not include `label`, `sql`, `apply_error`, or `message` fields.

### Backend behavior

1. Creates a `MigrationRecord` with `generated_by: "ai"` and validates SQL syntax via dry-run.
2. If `syntax_valid` is false, returns immediately with the validation error shape above — does not attempt apply.
3. If `apply_immediately` is true, acquires a connection and applies the migration through the standard migration apply path (with lock contention, governance, and epoch tracking).
4. Apply failures return the migration record with `apply_error` set — the migration is still created for later manual apply.
5. This endpoint has **no rate limit**.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Migration created (check `applied`, `syntax_valid`, and `apply_error` for apply status) |
| `400` | Migration creation failed (message: "Failed to create migration. Check the SQL syntax.") |
| `403` | Insufficient privileges (structured code: `INSUFFICIENT_PRIVILEGES`) or plan below Business or share-link |
| `404` | Connection not found |
| `409` | Apply blocked by lock contention (structured code: `APPLY_LOCK_CONTENTION`) |
| `503` | Target database unreachable |

### Error Response Shape (409)

```json
{
  "detail": {
    "status": "blocked",
    "code": "APPLY_LOCK_CONTENTION",
    "message": "Another schema migration is already applying for this connection.",
    "pending_predecessor_count": 0
  }
}
```

---

### Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-06-29 | Fixed | No | Corrected rate limits: `transactions` is 30/min (was grouped at 20/min), `locks` added to 20/min group. Documented that `recommendations/apply` has no rate limit. Fixed error codes to reflect actual implementation: most errors return `HTTP_ERROR` code, only `INSUFFICIENT_PRIVILEGES` and `APPLY_LOCK_CONTENTION` use structured codes. Added missing `RATE_LIMITED` (429) and `VALIDATION_ERROR` (422) error codes. Added missing 404/503 status codes to `history` and `recommendations` endpoints. Documented the different response shape when `syntax_valid` is false on `recommendations/apply`. |
| 2026-06-27 | Added | No | Full domain rewrite: 7 new collectors, health evaluator, tier gating, historical snapshots, AI recommendations |
