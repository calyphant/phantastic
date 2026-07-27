# Cross-Domain Propagation Map

"A method's behavior may be impacted by another domain." This is that map. Migrations is not an island —
it is the **write path for schema** and a **consumer** of backups, AI, governance, and notifications, and a
**publisher** on the workspace event bus. Below: every seam, its direction, the carrier field/event, its
current state, and the required wiring.

## The nervous system: `affected_objects` + `provenance`

Two fields make migrations legible to the rest of the app:

- **`affected_objects: [{kind, name, schema}]`** where `kind ∈ table | column | index | enum_type | extension`.
  This is *what a migration changes*. It is the join key into /tables, /extensions, column-types, schema-editor.
- **`generated_by` + `is_external_capture` + `provenance`** — *where a migration came from*: `manual` (a person),
  `diff` (schema-editor), `ai` (AI), `restore` (backups), `auto_migration` (system), or **captured from outside**
  (someone ran DDL directly on the DB and the system recorded it).

Everything below flows from these two.

## Outbound — migrations changes the world

| Seam | Direction | Carrier | Effect on the other domain | Current state | Required |
| --- | --- | --- | --- | --- | --- |
| **Schema / Tables** | migrations → tables | `affected_objects{kind:table\|column…}` + apply | Live schema changes; table list/columns/indexes change | ⚠ `list({table_name})` inbound is wired; **apply does not invalidate** | `invalidate("app:connection")` on every apply/applyAll/rollback success |
| **Extensions** | migrations → extensions | `affected_objects{kind:extension}` + "extensions required" (create risk analysis) | Extensions get enabled by a migration | ✗ not surfaced | On the /extensions page, show "enabled by migration X"; at author time show "will enable `pgcrypto`" |
| **Column-types / Schema tab** | migrations → schema | `affected_objects{kind:column\|enum_type\|index}` | Column defs, enums, indexes change | ✗ relies on same missing invalidation | Same cache invalidation; deep-link table schema tab ↔ migration |
| **Schema-editor** | migrations ↔ schema-editor | `generated_by:"diff"` (origin) + pending-change state | A schema-editor diff *becomes* a migration; applying it clears pending state | ◐ `SchemaChangeStatePanel`/`PendingChangeBanners` exist but not linked from timeline | Back-link `diff` rows to their editor session; reconcile pending banners after apply |
| **Pubsub / WebSocket** | migrations → all viewers | WS events `migration_applied`, `migration_rolled_back`, `migration_promotion_drift_checked` | Other users see state change live | ✗ **nobody subscribes**; UI polls `applyStatus`/5s | Subscribe via `pubsub.openWorkspaceWebSocket`; refetch+invalidate on relevant `entity_id` |
| **Notifications** | migrations → notifications | Governance mutations enqueue outbox entries | Reviewers/actors get notified | ❓ outbox methods unused; platform-notifications plane unconfirmed | Confirm delivery plane; wire the surface users actually read |

## Inbound — the world changes migrations

| Seam | Direction | Carrier | Why migrations needs it | Current state | Required |
| --- | --- | --- | --- | --- | --- |
| **Backups** | backups → migrations | `backup_id` on apply / applyAll / approval-request / promotion-apply; `backup_freshness_minutes` policy | Governance requires a fresh backup before risky applies | ⚠ free-text UUID box only | A **backup picker** (list recent, gray out stale per policy) |
| **AI** | ai → migrations | `explainConflicts` (advisory + safety); `ai_advisory_retention_days` | Explain conflicts; retention of advisories | ⚠ wired but errors flattened; `AiExplainPanel`/`AiQuotaModal` unused | Use the AI components; branch 429/503/413/502 |
| **Restore / Backups** | backups → migrations | `generated_by:"restore"`; rollback rejects restore records (400) | A restore produces a migration record | ✗ no provenance link; restore-record rollback not specially messaged | Provenance back-link to the backup; message the restore-record rollback case |
| **Connection role** | connections → migrations | `INSUFFICIENT_PRIVILEGES` (403) on create/apply | DB role must allow DDL | ◐ handled as generic block | "This connection's DB role is read-only" + link to connection settings |
| **Governance policy** | policy → everything | effective policy (approvals, windows, backup, redaction, role gates) | The rule engine for apply/approve/series/promotion | ◐ policy page reads it; gates not all consulted client-side | Resolve effective policy once; drive gates (esp. the missing approval gate) from it |

## "Drift" is one concept with two faces

The doc uses **drift** for two distinct flows. Give them **one visual language** (a shared Drift component):

1. **Promotion drift** (§6) — source bundle's expected schema vs target live schema. `drift_report{status, findings, recommendations}`, `blocked` on `hard_block`, `PROMOTION_DRIFT_STALE` on re-apply.
2. **External-capture drift** (§1/§2) — the live DB changed *outside* the migration system (`is_external_capture`, "inline external drift detection" on apply). These become migration rows tagged as captured.

Both answer "the database is not where the migrations think it is." Same severity grammar, same recommendations affordance, same red/amber/green. Build the drift renderer once; use it in the promotion stepper and on the timeline's captured rows.

## Baseline — the zero point

- A **baseline** is the introspected zero-point snapshot of a connection's schema (referenced on the governance page).
- It has **no `affected_objects`** (describes no change) → excluded from `table_name` filters → don't show table affordances on it.
- It **cannot be rolled back** (`BASELINE_ROLLBACK_FORBIDDEN` → operator recovery flow) → render without a rollback control, not a disabled one.
- FK metadata normalization (2026-07-11 changelog) ties baseline DDL rendering to the **schema-editor's** `ref_*` shape — a concrete migrations ↔ schema-editor coupling.

## One-screen summary

```
                         ┌───────────────── governance policy (rule engine) ─────────────────┐
                         │  approvals · windows · backup-freshness · redaction · role gates    │
                         └────────────┬───────────────────────────────────────────┬──────────┘
   backups ──backup_id──►             │                                            │
   AI ──advisory/safety──►      ┌──────▼──────┐   affected_objects / apply   ┌──────▼───────┐
   schema-editor ─diff─►  ······│  MIGRATIONS │ ───────────────────────────►│ schema/tables│
   backups ─restore─►           │  (write path│   invalidate app:connection  │ extensions   │
                                │  for schema)│                              │ column-types │
                                └──────┬──────┘                              └──────────────┘
                                       │ WS: migration_applied / rolled_back / drift_checked
                                       ▼
                            pubsub bus ──► every viewer   (+ notifications outbox ──► reviewers)
```
