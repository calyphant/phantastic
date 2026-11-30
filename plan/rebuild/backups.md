# Backups and restore

Backups, schedules, health and drills, restore sessions, and workspace backup storage. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/backups.md` (authorization matrix, tier limits, restore entitlements, statuses, the restore session state machine, admission payload, error codes), the decision to use restore sessions only and drop the legacy restore.

## Pages

| Page                                           | What it is                                                                                                                                                                                                                                                                                           | Main routes                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `/c/[connectionId]/backups`                    | Backups newest first: status, size, created, by, storage (managed or own bucket), last health result. "Create backup" (disabled while any backup is `pending` or `running`). Tabs: Backups, Schedule, Compare. A row opens the backup drawer. "Import backup file" for a `.calyph` file under 5 MiB. | `GET /backups/{id}`, `POST /backups/{id}`, `POST /backups/import`                                 |
| Backup drawer (panel)                          | Details, privilege warnings (amber when present), health history (latest 20), Download, Run full drill, Restore..., Delete.                                                                                                                                                                          | `GET .../{backup_id}`, `.../health`, `.../health/drill`, `.../download`, `DELETE .../{backup_id}` |
| Schedule tab                                   | Presets ("Daily at 02:00", "Weekly on Sunday") rather than cron, limited by the plan's minimum interval; hidden on plans without schedules.                                                                                                                                                          | `GET`/`POST`/`DELETE .../schedule`                                                                |
| Compare tab                                    | Pick two backups; change list with destructive changes highlighted.                                                                                                                                                                                                                                  | `POST /backups/{id}/diff`                                                                         |
| `/c/[connectionId]/backups/[backupId]/restore` | The restore wizard (below).                                                                                                                                                                                                                                                                          | restore-proposal, restore-sessions and session routes                                             |
| `/w/[ws]/settings/backup-storage`              | Own-bucket (BYO-S3) setup, credential rotation, disable, self-imposed limit, and usage split by pool.                                                                                                                                                                                                | `/backups/storage*`                                                                               |

## Backup jobs

- **Create** returns a `pending` record at once. The list then watches it with a bounded check (every 3 to 5 seconds, only while a job is `pending` or `running`, stopping after the plan's typical duration with "Still running, we'll notify you"); `backup_completed` and `backup_failed` notifications confirm it.
- **Statuses**: `pending`, `running`, `completed`, `failed`, `restored`. Unknown values render as unknown.
- **Admission refused** (409 with the admission payload): shows which limit was hit and the backend's `suggested_deletions`, each with a delete action, so the user can make room and retry.
- **Download** inspects `Content-Type`: JSON carries a presigned URL to open; otherwise the bytes are streamed and saved.
- **Delete** is irreversible (typed confirmation). A 502 means storage kept some parts and the record stays; the drawer says so and offers retry.

## Health and drills

- The badge comes from the latest `lite` health row and says only what it proves: present, right size, authentic header. It never says "restorable".
- "Run full drill" appears only when `drill_supported`; it restores into an isolated database. After 202 the drawer watches health for the new `full_drill` row (every 5 to 10 seconds, bounded). Plan limits on drill frequency and the workspace's 3-per-day cap are shown before starting.

## Restore wizard

Restore uses restore sessions only. A session moves through `proposed`, `preflighted`, `snapshot_staged`, `snapshot_downloaded`, `applying`, `applied`, `needs_decision`, `committed`, or ends `aborted`, `aborted_snapshot_expired` or `recovery_required`. The wizard follows the backend's state; "Cancel restore" (`abort`) is on every step until `committed`.

1. **Proposal** (`restore-proposal`): the schema difference between the backup and the live database, and the three actions with their eligibility. Ineligible actions show why (`blocked`, `blocked_by_plan`).

| Action                | What it does                                          | Who                                                                                          |
| --------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `diff_and_reconcile`  | Bring data back into the current schema               | editor; admin when the difference is lossy or destructive                                    |
| `handpick`            | Restore chosen tables only (plan limit on the number) | editor                                                                                       |
| `rewind_then_restore` | Rewind the schema to the backup's point, then restore | admin; only when the workspace allows rewind (`rewind_allowed`) and the backup has an anchor |

2. **Session** (`restore-sessions`) with the proposal's fingerprint, the chosen action, a conflict strategy (`skip`, `overwrite`, `review`), selected tables for `handpick`, and an idempotency key made once for this attempt.
3. **Preflight**: a background job; the wizard waits on its job status, then continues.
4. **Undo point**: stage a snapshot (required for rewind, recommended otherwise), download it, and confirm the download with its SHA-256 and size, computed in the browser. "Preview rewind" (`simulate-rewind`) shows the resulting schema before anything runs.
5. **Start**: the executor runs; the wizard waits for `applied` or `committed`.
6. **Needs decision** (`handpick` partial failure): shows which table conflicted; resolve and continue, or abort.
7. **Missing tables**: `RESTORE_TABLE_MISSING_LIVE` offers "Recreate tables" (`recreate-tables`), which goes through the schema-change flow as a migration, then returns to the wizard.
8. **Done**: committed shows what changed; `recovery_required` says an operator is needed and links to support.

Error codes such as `RESTORE_PROPOSAL_STALE` (start again from the proposal), `RESTORE_LOCK_CONTENTION` (another restore or an apply holds the connection), `RESTORE_LEASE_UNAVAILABLE` (`503` on preflight and start: the lock service is down, nothing was queued and the session is unchanged; retry later, and never say another restore is running), `ENTITLEMENT_EXCEEDED` (plan or policy limit, with the reason) and `REWIND_ANCHOR_REQUIRED` each map to a message and next step.

**The wizard survives a reload.** The session id goes into the page URL (`?session=`) the moment the session is created. On load the wizard reads it with `GET /backups/restore-sessions/{id}` and renders the step for its `state`; a `404` means it belongs to another workspace or is gone, and the wizard starts over. The backups page lists open sessions (`GET /backups/{connection_id}/restore-sessions`, `open=true`) and shows a "Resume restore" banner for each, including `recovery_required`, which still needs a person. Both reads need editor.

**Progress.** `restore_session_progress`, `backup_progress` and `drill_progress` on the workspace socket refetch the session, the backup list or the backup's health. They carry ids and state labels only and can be missed, so a slow fallback refresh stays (every 30 seconds while something is running).

## Backup storage (own bucket)

- Shows where new backups go: Calyphant-managed or the workspace's bucket.
- **Set or move** (`PUT /backups/storage`): provider form (AWS, R2, B2, MinIO, Wasabi, self-hosted) with the fields each needs. The dialog warns that this is a location change: new backups go there, old ones stay where they were.
- **Rotate credentials**, **Disable** (old external backups keep working), **Storage limit** (`null` for unlimited; the `message` is shown when the new limit is below current usage).
- **Usage**: two panels, managed (counts toward the plan) and own bucket (your cost), with `over_limit` shown prominently.

## Backend answers

- **Reading a restore session**: `GET /backups/restore-sessions/{id}` and the per-connection list shipped; the wizard resumes from them.
- **Backup and drill progress**: `backup_progress`, `drill_progress` and `restore_session_progress` shipped as refresh signals, with a slow fallback refresh.
