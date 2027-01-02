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
| Health report, history, AI recommendations, finding actions | Business | Team users get 403 with upgrade prompt |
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
| `GET /{id}/findings/{metric}/actions/preview` | Business | Blocked |
| `POST /{id}/findings/{metric}/actions/execute` | Business | Blocked |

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
| AI recommendations (apply) | 10/minute |
| Finding actions (preview) | 20/minute |
| Finding actions (execute) | 10/minute |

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
| `findings` | Alert list / panel | Severity-colored rows (critical first). Each row has `title`, expandable `detail`, `remediation` text, optional `sql_hint` in a code block, and an `actions` array of executable remediations (each with `kind`, `title`, `sql_preview`, `risk`, `reversible`, `rollback_sql`, `requires_confirm`, `automatable`, `restart_required`). Render an "Apply" button per action; diagnose-only kinds return guidance text, not a mutation |

#### Individual metric endpoints

| Endpoint | Chart type | Data key | Rendering notes |
| --- | --- | --- | --- |
| `GET /tables` | Horizontal bar chart | `data[].total_bytes` | Bars labeled by `table_name`, sorted by size desc |
| `GET /indexes` | Sortable table with heat | `data[].scans` | Flag `is_unused && !is_primary` rows with red badge. `is_valid: false` rows (failed CONCURRENTLY leftovers) get a blocking badge. Sort by scans asc |
| `GET /queries` | Sortable table | `data[].avg_ms` | Highlight rows where `cache_hit_pct < 95`. Sort by `avg_ms` desc |
| `GET /locks` | Table | `data[].granted` | Highlight blocked rows (`granted: false`) in red. Show `duration` column |
| `GET /connections` | Stacked bar or donut | `data.{active,idle,idle_in_transaction,waiting_on_lock}` | Segments by state. Draw max line at `max_connections`. `sessions_total` is cumulative (PG14+) — null on older servers |
| `GET /cache` | Two gauge cards | `data.table_cache_hit_ratio`, `data.index_cache_hit_ratio` | Same arc style as health report gauges. Green above 99%, yellow 95-99%, red below 95% |
| `GET /bloat` | Bar chart | `data[].bloat_ratio_pct` | Color bars: green < 5%, yellow 5-20%, red > 20%. Label with `tablename`. Render `toast[]` as a second section (owner table + toast bytes + TOAST dead-tuple ratio) |
| `GET /replication` | Gauge card per replica | `data[].replay_lag_seconds` | Only render section if array is non-empty. Green < 10s, yellow 10-60s, red > 60s |
| `GET /xid` | Gauge cards | `data.xid_percent_used`, `data.mxid_percent_used` | 0-100% scales. Red zone above 75%. `mxid_tables[]` lists per-table freeze targets |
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

### Request

No query parameters or request body.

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

### Backend behavior

- Queries `pg_stat_user_tables` and `pg_total_relation_size` for sizes and tuple counts.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Powers the table size bar chart. Sort by `total_bytes` descending. Flag tables where `xid_age` exceeds 200,000,000 (XID wraparound risk).

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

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
      "is_valid": true,
      "is_unused": false
    }
  ],
  "restricted": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `is_valid` | boolean | False = leftover from a failed `CONCURRENTLY` build. Invalid indexes cost writes and serve no reads — surfaced as its own health finding |

### Backend behavior

- Queries `pg_stat_user_indexes` and `pg_statio_user_indexes` to identify scan ratios.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Show index usage table sorted by scans ascending. Highlight rows where `is_unused` is true and `is_primary` is false — these are candidates for removal.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/queries

Slow queries from `pg_stat_statements`, ranked by average execution time.

### Request

| Param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `min_ms` | query float | `100.0` | ge 0 | Minimum average duration to include |
| `limit` | query int | `20` | ge 1, max 100 | Number of queries to return |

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

### Backend behavior

- Reads `pg_stat_statements` ordered by mean execution time.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Display as a table sorted by `avg_ms` descending. Queries with `cache_hit_pct` below 95 should be flagged. If `restricted` is true, show message that `pg_stat_statements` extension is not installed.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/locks

Active database locks with wait events and durations.

### Request

No query parameters or request body.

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
      "duration": 135.2,
      "wait_event_type": "Lock",
      "wait_event": "relation"
    }
  ],
  "restricted": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `duration` | number \| null | Seconds since the holder's query started. |

### Backend behavior

- Inspects `pg_locks` joined with `pg_stat_activity` to detect lock contention.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Show blocked locks (where `granted` is false) prominently. Display `duration` to identify long-held locks. Limit: 50 rows.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/connections

Connection state breakdown: active, idle, idle-in-transaction, waiting on locks.

### Request

No query parameters or request body.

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
    "max_connections": 100,
    "sessions_total": 48210
  },
  "restricted": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `sessions_total` | integer \| null | Cumulative sessions since stats reset (PG14+). `null` on older servers — connection churn is then unavailable |

### Backend behavior

- Inspects `pg_stat_activity` grouped by state and client address.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Powers the connection utilization gauge. Calculate utilization as `total / max_connections * 100`. Above 70% is warning, above 85% is critical. Flag `idle_in_transaction` > 0 as it blocks vacuum. `sessions_total` feeds the Connection Churn gauge in the health report (rate of new sessions/sec; above 10/s warning, above 50/s critical) — available on PG14+ only.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/cache

Buffer cache hit ratios for tables and indexes.

### Request

No query parameters or request body.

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

### Backend behavior

- Calculates buffer cache hit ratio from `pg_statio_user_tables` and `pg_statio_user_indexes`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Display as two gauges. Both ratios should be above 99% for a well-tuned database. Below 95% is a concern — suggest increasing `shared_buffers`.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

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
  "toast": [
    {
      "owner_schema": "public",
      "owner_table": "documents",
      "toast_schema": "pg_toast",
      "toast_bytes": 536870912,
      "toast_dead_tup": 120000,
      "toast_live_tup": 800000,
      "toast_bloat_ratio_pct": 13.04
    }
  ],
  "restricted": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `toast` | array | TOAST tables over 100MB mapped to their owner table. Empty array is the normal no-toast case. VACUUM the owner table to reclaim; VACUUM does not shrink the file |

### Backend behavior

- Estimates dead tuple accumulation from `pg_stat_user_tables.n_dead_tup`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Show as a bar chart sorted by `bloat_ratio_pct` descending. Above 5% is warning, above 20% is critical. If `last_autovacuum` is null, flag that autovacuum has never run on this table. Limit: 20 rows.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/replication

Replication lag for all connected replicas.

### Request

No query parameters or request body.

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

### Backend behavior

- Reads replication lag metrics from `pg_stat_replication`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Only show replication section if `data` array is non-empty. Display `replay_lag_seconds` as a gauge per replica. Above 10s is warning, above 60s is critical.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/xid

Transaction ID (XID) wraparound proximity. XID wraparound forces a protective database shutdown — this is a top-5 PostgreSQL failure mode.

### Request

No query parameters or request body.

### Response

Status: `200`

```json
{
  "data": {
    "datname": "myapp_production",
    "xid_age": 450000000,
    "xid_percent_used": 20.95,
    "xids_remaining": 1697483647,
    "mxid_age": 1200000,
    "mxid_percent_used": 0.06,
    "mxid_tables": [
      { "schemaname": "public", "tablename": "orders", "mxid_age": 1200000 }
    ]
  },
  "restricted": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `mxid_age` / `mxid_percent_used` | integer / float | Multixact wraparound proximity (second safety valve besides XID). Same 50%/75% thresholds. Multixact members-space exhaustion is not monitored |
| `mxid_tables` | array | Top 5 owner tables by multixact age — per-table `VACUUM (FREEZE)` targets. Never vacuum `pg_toast_*` directly |

### Backend behavior

- Computes transaction ID consumption and wraparound safety margins from `pg_database`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Display `xid_percent_used` as a gauge (0-100%). Above 50% is warning, above 75% is critical. At critical levels, show remediation: "Run VACUUM FREEZE immediately."

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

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

### Backend behavior

- Reads autovacuum timestamps and vacuum activity from `pg_stat_user_tables`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Sort by `dead_ratio_pct` descending. Tables with high dead ratio and null `last_autovacuum` need attention. Limit: 20 rows.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/transactions

Long-running transactions that may block vacuum and cause bloat.

### Request

No query parameters or request body.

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

### Backend behavior

- Identifies active transactions older than 5 minutes from `pg_stat_activity`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Show transactions sorted by `txn_duration_seconds` descending. Above 5 minutes is warning, above 15 minutes is critical. Query text is truncated to 200 characters. Limit: 20 rows.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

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

### Backend behavior

- Calculates sequential scan ratios on tables exceeding 1,000 live rows.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Tables with `seq_scan_ratio_pct` above 50% on large tables likely need indexes. Sort by `seq_tup_read` descending. Limit: 20 rows.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/checkpoints

Checkpoint frequency and I/O statistics. Reads `pg_stat_checkpointer` on PG17+ with fallback to `pg_stat_bgwriter` on older versions.

### Request

No query parameters or request body.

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

### Backend behavior

- Inspects `pg_stat_checkpointer` (PG17+) or `pg_stat_bgwriter` (older) for checkpoint write/sync overhead.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Display `requested_checkpoint_pct` as a gauge. Above 50% means checkpoints are being forced by WAL pressure — suggest increasing `max_wal_size`. High `buffers_backend` relative to `buffers_checkpoint` indicates backends are doing their own writes (bad for performance).

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

## GET /{connection_id}/temp-files

Temporary file usage from `pg_stat_database` — indicates queries spilling to disk.

### Request

No query parameters or request body.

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

### Backend behavior

- Inspects `temp_files` and `temp_bytes` spilled to disk from `pg_stat_database`.
- Connects directly using the validated workspace connection pool.

### Frontend intent

Display `temp_bytes` as a formatted size. Non-zero `temp_files` suggests `work_mem` may be too low for the workload. `deadlocks` > 0 is always worth flagging.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Metric statistics retrieved successfully. |
| `401` | Authentication required. |
| `403` | Insufficient workspace permissions or share-link session. |
| `404` | Connection not found in workspace. |
| `503` | Target database unreachable or pg_monitor permission missing. |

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
      "sql_hint": "SHOW shared_buffers;",
      "actions": [
        {
          "kind": "diagnose_cache",
          "title": "Find disk-read drivers before resizing cache",
          "sql_preview": "SELECT query, shared_blks_read FROM pg_stat_statements ORDER BY shared_blks_read DESC LIMIT 10;",
          "risk": "low",
          "reversible": true,
          "rollback_sql": null,
          "requires_confirm": false,
          "automatable": false,
          "restart_required": false
        }
      ]
    }
  ],
  "category_scores": [
    { "category": "Storage", "score": 85, "status": "warning", "metric_count": 3 },
    { "category": "Performance", "score": 100, "status": "healthy", "metric_count": 3 },
    { "category": "Connections", "score": 100, "status": "healthy", "metric_count": 2 },
    { "category": "Maintenance", "score": 100, "status": "healthy", "metric_count": 1 },
    { "category": "Replication", "score": 0, "status": "unknown", "metric_count": 0 }
  ],
  "status_counts": { "healthy": 8, "warning": 1, "critical": 0, "unknown": 0 },
  "collected_at": "2026-06-27T08:30:00Z",
  "connection_id": "abc-123",
  "pg_version": "PostgreSQL 16.1 on x86_64-pc-linux-gnu",
  "counters": { "collected_at": "2026-06-27T08:30:00Z", "sessions_total": 48210, "sequences": { "public.orders.id": { "last_value": 1073741824, "capacity": 2147483647, "min_value": 1 } }, "stale_tables": ["public.orders"] }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `counters` | object \| null | Cumulative counters consumed by the next report for rate-based gauges: `sessions_total` (PG14+), `sequences` (per-key `last_value`/`capacity`/`min_value` keyed by `schema.table.column`), `stale_tables` (schema-qualified `schema.table` names; legacy bare names still match). `null` on legacy snapshots — rate gauges are then absent, never zero |

### Visualization mapping

| Response field | Chart type | Notes |
| --- | --- | --- |
| `gauges` | Gauge / number cards | Each gauge has `threshold_warning`, `threshold_critical`, and `range_min`/`range_max` for color zones |
| `findings` | Alert panel / list | Sorted by severity (critical first). Only non-healthy metrics appear. Each has `remediation` text, optional `sql_hint` (identifiers pre-filled and quoted, never `{table}` placeholders; quoted names with hyphens/spaces supported), and an `actions` array (see preview/execute endpoints) |
| `category_scores` | Radar / spider chart | 5 categories, each 0-100. Categories with `metric_count: 0` had no data — score is `0` with `unknown` status (show as dashed/gray axis, never as perfect) |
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
| Multixact Usage | percent | 50% / 75% | Above is bad |
| Worst Sequence Usage | percent | 50% / 75% | Above is bad (int2/int4 keys; start BIGINT migration early) |
| Sequence Exhaustion Lead Time | days | 90d / 30d | Below is bad (rate-based; takes precedence when a consumption rate exists; `0d` when already past capacity/floor) |
| Longest Transaction | seconds | 300s / 900s | Above is bad |
| Worst Seq Scan Ratio | percent | 50% / 80% | Above is bad |
| Replication Lag | seconds | 10s / 60s | Above is bad (only if replicas exist) |
| Forced Checkpoint Ratio | percent | 50% / 80% | Above is bad |
| Temp Disk Usage | bytes | 10MB / 100MB | Above is bad |
| Unused Index Bytes | bytes | 1GB / 10GB | Above is bad (trusted stats ≥14 days only; excludes unique/primary/constraint/FK-covering) |
| Redundant Index Bytes | bytes | 1GB / 10GB | Above is bad (covered-prefix or duplicate indexes; exact duplicates flag the newer higher-oid index, keeping the older one) |
| Invalid Index Count | count | ≥1 / >5 | Above is bad (failed CONCURRENTLY leftovers) |
| Connection Churn | count | 10/s / 50/s | Above is bad (needs a previous snapshot; PG14+ only) |
| Unindexed Foreign Keys | count | ≥1 / >5 | Above is bad (child >10MB with parent writes only) |
| Stale Stats Tables | count | ≥1 / >10 | Above is bad (modifications past 2× analyze threshold) |
| Worst TOAST Dead Tuple Ratio | percent | 5% / 20% | Above is bad (toast tables >100MB only) |
| Lock Table Usage | percent | 70% / 85% | Above is bad (guidance only; point-in-time sampling rarely catches spikes) |
| Max Partitions Per Parent | count | 100 / 1000 | Above is bad |

Additional critical findings without gauges: `enable_partition_pruning=off` (global misconfiguration), rapid database growth (>20% warning, >40% critical vs last snapshot; baselines older than 7 days are ignored), and per-table `ALTER ... SET (autovacuum_analyze_scale_factor)` suggestions for tables stale across 3+ consecutive snapshots (names are schema-qualified `schema.table`; the `ALTER` targets the table's own schema, never implicit `public`). Growth findings appear in both live reports and stored background snapshots.

### Backend behavior

1. Acquires pooled connection to target database with 10s statement timeout.
2. Runs all 22 collectors sequentially on one connection from a declarative registry. Total timeout: 30 seconds. If timeout fires, returns partial results.
3. Slow catalog scans (unused/redundant indexes, unindexed FKs, partitions) run at most hourly per connection and are served from cache between runs; cached values are labeled with their age.
4. Individual collector failures are isolated — failed collectors return restricted envelope, others continue. Checks a PostgreSQL version cannot provide return `unsupported` (distinct from `restricted`, which means permission/extension missing); `unsupported` slices produce no gauge, never a healthy `0`.
5. Fetches the last 3 snapshots from `monitoring_snapshots` to compute database size growth, connection churn, and sequence exhaustion lead times from cumulative counters. Growth baselining is a shared helper used by both the live endpoint and the background snapshot worker, so stored snapshots carry the same growth finding (no split-brain); baselines older than 7 days are ignored on all size fields. Sequence FK-child attribution is one batched lookup for warning-level sequences (no per-sequence fan-out).
6. Evaluator applies thresholds (pure CPU, no I/O), produces gauges, findings, category scores, and a `counters` block (sessions total, per-sequence values keyed by `schema.table.column`, schema-qualified stale table names) consumed by the next report. `counters` is additive — legacy snapshots without it simply skip rate-based gauges; legacy bare stale names still match qualified ones.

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
| `trend` | array | Chart-ready points `{t, score, status}`: `t` an ISO-8601 timestamp, `score` 0-100, `status` the same enum as `overall_status`. Use for sparkline/line charts |
| `truncated` | boolean | True if more snapshots exist than the 200-row limit. Reduce `hours` for full resolution |
| `count` | integer | Number of snapshots returned |

### Frontend intent

Use `trend` array directly for line chart rendering. Each point is 15 minutes apart. If `truncated` is true, show indicator that the time range exceeds available resolution.

### Backend behavior

- Queries `monitoring_snapshots` table filtered by `connection_id`, `workspace_id`, and `collected_at >= now - hours`.
- Sorted ascending by time. Maximum 200 rows.
- Snapshots are collected automatically every 15 minutes by a background maintenance task for Business+ workspaces.
- 30-day retention. Snapshots older than 30 days are purged daily. Snapshots from downgraded workspaces are also purged.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may return empty arrays if no snapshots exist yet) |
| `403` | Plan is below Business, or share-link token |
| `503` | `AUTH_UNAVAILABLE`: the credential cannot be checked because the database is not ready |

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
- Each returned item is the closed `{title (max 60), reason (max 200), impact, sql, table, affected_queries (1 to 5, each max 200)}`.
- AI output is parsed as JSON and validated item-by-item (required `title`/`reason`/`impact`/`sql`/`table`/`affected_queries`, `impact` in high/medium/low, index-only SQL allowlist, single statement). Invalid items are dropped; invalid JSON returns empty array, does not error.
- Provider failures return a generic message (backend details are logged server-side, never leaked).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may return empty recommendations array) |
| `403` | Plan is below Business, share-link token, or no workspace context |
| `404` | Connection not found |
| `500` | AI provider error (message: "Recommendation generation failed. Try again later.") |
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

1. Derives a `down_sql` rollback automatically for `CREATE INDEX` (inverse `DROP INDEX`); `DROP INDEX` has no reconstructible rollback.
2. Creates a `MigrationRecord` with `generated_by: "ai"` and validates SQL syntax via dry-run.
3. If `syntax_valid` is false, returns immediately with the validation error shape above — does not attempt apply.
4. If `apply_immediately` is true, acquires a connection and applies the migration through the standard migration apply path (with lock contention, governance, and epoch tracking).
5. Apply failures return the migration record with `apply_error` set — the migration is still created for later manual apply.
6. Rate limited to 10 requests per minute. SQL is allowlisted to `CREATE INDEX`/`DROP INDEX` only (single statement).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Migration created (check `applied`, `syntax_valid`, and `apply_error` for apply status) |
| `400` | Migration SQL rejected by validation (message: "Failed to create migration. Check the SQL syntax.") |
| `403` | Insufficient privileges (structured code: `INSUFFICIENT_PRIVILEGES`) or plan below Business or share-link |
| `404` | Connection not found (including blocked `CONNECTION_NOT_FOUND` lineage state) |
| `409` | Apply blocked by lineage/governance or lock contention (structured `code`, e.g. `APPLY_LOCK_CONTENTION`) |
| `500` | Internal error during migration creation (message: "Failed to create migration due to an internal error. Try again later.") |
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

## GET /{connection_id}/findings/{metric}/actions/preview `[Business+]`

Preview safe remediation actions for a finding metric. Read-only — never mutates the target database.

Valid `metric` values: `cache_hit_ratio`, `index_cache_hit_ratio`, `connection_utilization`, `dead_tuple_ratio`, `xid_percent_used`, `mxid_percent_used`, `longest_txn_seconds`, `seq_scan_ratio`, `replication_lag_seconds`, `requested_checkpoint_pct`, `temp_bytes`, `temp_bytes_per_second`, `database_size`, `sequence_pct_used`, `seq_days_to_exhaustion`, `unused_index_bytes`, `redundant_index_bytes`, `invalid_index_count`, `connection_churn_per_sec`, `unindexed_fk_count`, `stale_table_count`, `worst_toast_dead_tup_ratio`, `lock_table_pct`, `max_partitions_per_parent`.

### Request

| Param | Type | Default | Notes |
| --- | --- | --- | --- |
| `schema_name` | query string | `"public"` | Target schema for table-level identifier fill |

### Response

Status: `200`

```json
{
  "connection_id": "abc-123",
  "metric": "dead_tuple_ratio",
  "actions": [
    {
      "kind": "vacuum_table",
      "title": "Vacuum worst table orders",
      "sql_preview": "VACUUM (VERBOSE, ANALYZE) \"orders\";",
      "risk": "low",
      "reversible": true,
      "rollback_sql": null,
      "requires_confirm": false,
      "automatable": true,
      "restart_required": false
    },
    {
      "kind": "alter_table_autovacuum",
      "title": "Tune autovacuum aggressiveness on orders",
      "sql_preview": "ALTER TABLE \"orders\" SET (autovacuum_vacuum_scale_factor = 0.05, autovacuum_vacuum_cost_limit = 2000);",
      "risk": "low",
      "reversible": true,
      "rollback_sql": "ALTER TABLE \"orders\" RESET (autovacuum_vacuum_scale_factor, autovacuum_vacuum_cost_limit);",
      "requires_confirm": true,
      "automatable": false,
      "restart_required": false
    }
  ]
}
```

### Frontend intent

Render one card per action with risk badge (`low`=green, `medium`=yellow, `high`=red), the `sql_preview` in a code block, and a confirm checkbox when `requires_confirm` is true. Diagnose-only kinds (`diagnose_*`) have no mutation path — show their SQL as guidance. The execute button calls the execute endpoint with the chosen `action_kind`.

### Backend behavior

- Fetches only the collector slice needed to fill identifiers (bloat for dead-tuple/size/TOAST, seq-scans for seq-scan ratio, long-txns for transaction actions, sequences for sequence migration previews, and the matching slice per new metric). Other metrics render from gauge context alone.
- Deterministic: same metrics produce the same actions. Backend kills and global `work_mem` are never `automatable`. `CONCURRENTLY` index DDL executes only through the autocommit executor (single allowlisted statement, extended timeout, post-build validity check) — never through the migration apply transaction, which Postgres rejects for `CONCURRENTLY`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success (may return empty `actions` for unknown-at-runtime metrics) |
| `403` | Plan is below Business, or share-link token |
| `404` | Connection not found, or unknown `metric` value |
| `503` | Target database unreachable |

---

## POST /{connection_id}/findings/{metric}/actions/execute `[Business+]`

Execute a previewed remediation action. Guarded mutation — `requires_confirm` actions reject without explicit `confirm: true`.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `action_kind` | string | Yes | One of the `kind` values from the preview response |
| `confirm` | boolean | No | Default: false. Required when the action has `requires_confirm: true` |
| `idempotency_key` | string | No | Client-supplied key; server generates a deterministic one when omitted |

```json
{
  "action_kind": "vacuum_table",
  "confirm": false
}
```

### Response

Status: `200`

```json
{
  "connection_id": "abc-123",
  "metric": "dead_tuple_ratio",
  "action_kind": "vacuum_table",
  "executed": true,
  "sql": "VACUUM (VERBOSE, ANALYZE) \"orders\";",
  "result": "Action executed successfully.",
  "idempotency_key": "monact-9f2c41ab77d03e10c4d88f2e1a2b3c4d",
  "verification": { "worst_bloat_ratio_pct": 1.2 }
}
```

Diagnose-only kinds return `executed: false` with guidance in `result` — no mutation is performed through this endpoint.

### Frontend intent

Disable the execute button until the confirm checkbox is checked for `requires_confirm` actions. After success, show the `verification` block as before/after evidence and refresh the health report to render the score delta.

### Backend behavior (execute)

0. Requires workspace role editor, admin or owner and a connection whose privilege probe says it is writable, like every other write route. `preview` stays open to any member because it never mutates.
1. Rebuilds the action list server-side from live collector data (never trusts client-supplied SQL — only `action_kind` is accepted).
2. Unknown `action_kind` for the metric returns 404. Diagnose-only kinds (`diagnose_*`) return `executed: false` without touching the target.
3. `requires_confirm` without `confirm: true` returns 409.
4. Mutating kinds (`vacuum_table`, `vacuum_freeze`, `analyze_table`, `alter_table_autovacuum`, `alter_system`, `cancel_backend`) execute directly on the target with statement timeouts — they cannot go through the migration apply transaction (`VACUUM` and cancel are txn-incompatible). Non-concurrent index DDL continues to use the recommendations/apply migration pipeline.
5. `CONCURRENTLY` index kinds (`create_index_concurrently`, `drop_index_concurrently`) run through the autocommit executor: exactly one allowlisted statement, 30-minute statement timeout, post-build validity check; the 10s monitoring guard is restored before verification. A `CREATE` that leaves an `INVALID` index returns `executed: true` with a warning in `result` (never reported as success); a build whose index is missing afterwards reports `verification.found: false` with a manual-check warning. Unqualified names fall back to `public` for existence checks. Partition-scoped index work stays manual/diagnose-only. Every execution is audit-logged with workspace, connection, metric, kind, and user (SQL excluded from logs).
6. Best-effort verification re-check scoped to the metric is included in `verification` (never fails the request). It is one closed object: each metric sets its own key (`worst_bloat_ratio_pct`, `open_txn_count`, `connections`, `checkpoints`, `worst_sequence_pct_used`, `mxid_percent_used`, `unindexed_fk_count`, `stale_table_count`, `lock_table_pct`, `max_partitions`) and the index executor sets `index`, `indisvalid`, `found` or `dropped`. Every other key is `null`.
7. Re-execution with the same idempotency key is safe (direct kinds are idempotent by construction).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Previewed action returned (`executed` true/false — check the flag) |
| `403` | Plan is below Business, share-link token, workspace role below editor, read-only connection (`detail.code: READ_ONLY_CONNECTION`, or `ACCESS_UNVERIFIED` while write access has not been verified), or insufficient target-DB privileges |
| `404` | Connection not found, unknown `metric`, or `action_kind` not available for the metric |
| `409` | Action requires `confirm: true` |
| `422` | Request body failed validation |
| `500` | Action execution failed on the target |
| `503` | Target database unreachable |

---

### Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-12-04 | Contract | No | The plain errors of these routes carry a code from one closed set (`MonitoringErrorCode`), such as `CONNECTION_NOT_FOUND`, `FINDING_METRIC_UNKNOWN`, `ACTION_CONFIRMATION_REQUIRED` or `RECOMMENDATION_FAILED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. |
| 2026-11-22 | Contract | No | `403`s carry codes: `WORKSPACE_CONTEXT_REQUIRED`, `SHARE_GUEST_FORBIDDEN`, `ENTITLEMENT_EXCEEDED` (Team and Business plan gates), `INSUFFICIENT_ROLE` (finding actions need editor), `INSUFFICIENT_PRIVILEGES` (database role). See [Coded 403s](./teams.md#coded-403s). |
| 2026-12-31 | Contract | No | `403` `ENTITLEMENT_EXCEEDED` from monitoring plan gates now includes `detail.required_plan` (`"team"` or `"business"`) so clients can distinguish the Team and Business gates without parsing `message`. |
| 2026-10-06 | Fixed | No | Growth baseline is now a shared helper used by the live health-report endpoint and the background snapshot worker (stored snapshots carry the Database Growth finding; previously live-only). The 7-day staleness guard applies to the whole baseline snapshot, not just `total_bytes` (legacy gauge fallbacks no longer resurrect stale baselines). Exact-duplicate indexes flag the newer higher-oid index. FK diagnostic hints keep quoted identifiers intact for hyphenated/odd table names. |
| 2026-10-06 | Added | No | Performance checks: health report gains 12 gauges (Multixact Usage, Worst Sequence Usage, Sequence Exhaustion Lead Time, Unused/Redundant Index Bytes, Invalid Index Count, Connection Churn, Unindexed Foreign Keys, Stale Stats Tables, Worst TOAST Dead Tuple Ratio, Lock Table Usage, Max Partitions Per Parent) plus a `counters` block for rate-based gauges; `xid` gains `mxid_*` + `mxid_tables`; `bloat` gains `toast[]`; `connections` gains `sessions_total` (null pre-14); `indexes` gains `is_valid`; 12 new preview/execute `metric` values; new direct-execute kinds `analyze_table`, `create_index_concurrently`, `drop_index_concurrently` (autocommit executor with validity check). Collectors run from a registry (22 total); slow scans cached hourly with age labels. All additive — no field removed or renamed. |
| 2026-10-04 | Added | No | Finding actions: `GET .../findings/{metric}/actions/preview` (20/min) and `POST .../actions/execute` (10/min), Business-gated. Findings now include an `actions` array with risk/reversibility/confirm metadata; `sql_hint` identifiers are pre-filled. Empty radar categories score `0/unknown` (was `100/unknown`); Maintenance holds XID only (dead-tuple deduped). `queries`/`recommendations` validate `min_ms >= 0`, `limit 1-100`. AI recommendations are item-validated with generic 500s; `recommendations/apply` auto-derives `down_sql` and maps blocked/infra errors to 404/409/500. |
| 2026-06-29 | Fixed | No | Corrected rate limits: `transactions` is 30/min (was grouped at 20/min), `locks` added to 20/min group. Documented that `recommendations/apply` has no rate limit. Fixed error codes to reflect actual implementation: most errors return `HTTP_ERROR` code, only `INSUFFICIENT_PRIVILEGES` and `APPLY_LOCK_CONTENTION` use structured codes. Added missing `RATE_LIMITED` (429) and `VALIDATION_ERROR` (422) error codes. Added missing 404/503 status codes to `history` and `recommendations` endpoints. Documented the different response shape when `syntax_valid` is false on `recommendations/apply`. |
| 2026-06-27 | Added | No | Full domain rewrite: 7 new collectors, health evaluator, tier gating, historical snapshots, AI recommendations |
| 2026-11-19 | Fixed | No | `POST .../actions/execute` now requires editor or above and refuses read-only connections with `403` and `detail.code: READ_ONLY_CONNECTION`. Previously any member of a Business workspace could run it. `preview` is unchanged. |
| 2026-11-19 | Contract | No | Collector, recommendation, health and history routes declare response schemas. Wire shapes unchanged. |
