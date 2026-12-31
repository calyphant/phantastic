# Monitoring

Database health for one connection. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/monitoring.md` (tier gating, authorization matrix, privilege handling, rate limits, visualization guide), the `dataviz` skill for every chart.

## Page (`/c/[connectionId]/monitoring`)

**Business plan and above**: the health report is the page.

| Section                                                 | Source                     | Chart                                                                      |
| ------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------- |
| Score and status                                        | `GET .../health-report`    | Score with status, and a donut of findings by severity                     |
| Gauges: cache hit, connection use, XID age, checkpoints | health report              | Gauges with the doc's warning and critical thresholds                      |
| Findings                                                | health report              | List by severity; each opens its actions (below)                           |
| Trend                                                   | `GET .../history`          | Line of score over time, one point per 15 minutes; a note when `truncated` |
| Recommendations                                         | `POST .../recommendations` | Cards by impact with the `CREATE INDEX` SQL and "Apply"                    |

**Team plan**: the individual metric tabs below, with the health report, history, recommendations and actions shown as an upgrade prompt.

**Metric tabs** (all plans with monitoring), each from its own route, loaded when opened:

| Tab                                              | Route             | Display                                                                  |
| ------------------------------------------------ | ----------------- | ------------------------------------------------------------------------ |
| Overview                                         | `overview`        | Summary cards: size, connections, cache hit, tables and indexes, version |
| Tables                                           | `tables`          | Bar chart of size; XID age over 200 million flagged                      |
| Indexes                                          | `indexes`         | Table by scans; unused non-primary indexes highlighted                   |
| Queries                                          | `queries`         | Slowest by average time; cache hit under 95% flagged                     |
| Locks                                            | `locks`           | Blocked locks first, with duration                                       |
| Connections                                      | `connections`     | Use gauge (warning 70%, critical 85%); idle in transaction flagged       |
| Cache                                            | `cache`           | Two gauges, table and index                                              |
| Bloat, Vacuum                                    | `bloat`, `vacuum` | Bars by dead-tuple ratio; never-vacuumed flagged                         |
| Replication                                      | `replication`     | Shown only when replicas exist; lag gauges                               |
| XID                                              | `xid`             | Wraparound gauge with the doc's remediation text at critical             |
| Transactions, Seq scans, Checkpoints, Temp files | their routes      | Tables and gauges with the doc's thresholds                              |

## Rules

- **Restricted answers.** When the database role lacks `pg_monitor`, a metric returns `{data: null, restricted: true, restriction_message, required_role}`. The tab shows that message and the role to grant, not an error. A missing `pg_stat_statements` extension is shown the same way on Queries, with a link to Extensions.
- **No polling.** Data is read when a tab opens and on "Refresh". Business plans get history from the backend's 15-minute snapshots.
- **Rate limits** per route group are respected by loading tabs lazily; a 429 (`RATE_LIMITED`, `Retry-After`) disables Refresh until then.
- **Thresholds** come from the doc, kept in one place, so every chart and badge agrees.

## Actions

- **Apply a recommendation** (`recommendations/apply`): creates a tracked migration and optionally runs it, through the apply flow in [migrations.md](./migrations.md). The dialog shows the SQL.
- **Finding actions**: `findings/{metric}/actions/preview` lists actions with a risk badge and the SQL. Diagnose-only actions have no button. Actions that need confirmation enable "Run" only after the checkbox. After `execute`, the verification block shows before and after, and the health report is reloaded to show the score change.
- Both need the Business plan and refuse share-link guests. `execute` needs editor or above and refuses read-only connections with `403 READ_ONLY_CONNECTION`; the console shows "Run" only to editors and above on a writable connection. `preview` stays open to every member.

## Backend answers

- **Finding actions**: role and read-only checks shipped on `execute`.
- **Plan-gating signal**: `403 ENTITLEMENT_EXCEEDED` from monitoring plan gates carries `detail.required_plan` (`"team"` or `"business"`) so Team vs Business gates render deterministically without parsing `message`.
