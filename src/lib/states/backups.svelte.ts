/**
 * src/lib/states/backups.svelte.ts
 *
 * Backup and restore lifecycle state.
 *
 * ── Backup creation ────────────────────────────────────────────────────────────
 * createBackup() returns 202 immediately (status: "pending").
 * Call startPolling(connectionId, token) to watch status until completed/failed.
 * Disable the "Trigger Backup" button while any backup has status pending|running.
 *
 * ── Restore: two-phase (.calyph format) ──────────────────────────────────────
 * Phase 1: startRestore(connectionId, backupId, token)
 *   → fires POST with no strategy body → returns job_id → polls automatically
 *   → when COMPLETED + has_conflicts: true → restorePhase1 populated in state
 *   → when COMPLETED + has_conflicts: false → calls phase 2 automatically with
 *      the default strategy ("skip") — or the caller can set restoreStrategy first
 *
 * Phase 2: confirmRestore(strategy)
 *   → called manually when UI has shown conflict resolution UI
 *   → fires POST with { strategy, restore_session_id } → polls to completion
 *
 * SQL format: one-phase, no conflict detection — use startRestore() directly;
 * the auto-advance to phase 2 will not apply (phase 1 result has no restore_session_id
 * for SQL backups).
 *
 * ── Polling ────────────────────────────────────────────────────────────────────
 * Polling uses setInterval at 2s. It is automatically stopped:
 *   - When job status reaches COMPLETED or FAILED.
 *   - When stopPolling() is called (e.g. on component unmount).
 * Always call stopPolling() in a cleanup effect.
 *
 * ── Download ──────────────────────────────────────────────────────────────────
 * resolveDownloadUrls() fetches presigned URLs for all parts in sequence.
 * The caller is responsible for triggering the actual downloads
 * (window.open / <a download> per URL).
 */

import type {
  Backup,
  RestoreJobResponse,
  RestorePhase1Result,
  RestoreStrategy,
  BackupFormat,
} from "$lib/api/types.js";

// ─── Polling interval ─────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 2000;

// ─── State ────────────────────────────────────────────────────────────────────

export const backupsState = $state({
  items: [] as Backup[],
  loading: false,
  creating: false,
  error: null as string | null,

  // ── Active restore job ────────────────────────────────────────────────────
  restoreJob: null as RestoreJobResponse | null,
  restoring: false,
  /** Populated when phase 1 completes and has_conflicts is true. */
  restorePhase1: null as RestorePhase1Result | null,
  /** Strategy selected by the user in the conflict UI. */
  restoreStrategy: "skip" as RestoreStrategy,

  // ── Download ──────────────────────────────────────────────────────────────
  downloadProgress: null as {
    backupId: string;
    currentPart: number;
    totalParts: number;
    urls: string[];
  } | null,

  _connectionId: null as string | null,
  _token: null as string | null,
  _pollTimer: null as ReturnType<typeof setInterval> | null,
  _activeJobId: null as string | null,

  // ── Derived ────────────────────────────────────────────────────────────────

  /** True when any backup is in flight — disable "Trigger Backup" button. */
  get isBackupInFlight(): boolean {
    return backupsState.items.some(
      (b) => b.status === "pending" || b.status === "running"
    );
  },

  get latestBackup(): Backup | null {
    return backupsState.items[0] ?? null;
  },

  get restoreHasConflicts(): boolean {
    return backupsState.restorePhase1?.has_conflicts === true;
  },

  get isRestorePolling(): boolean {
    return backupsState._pollTimer !== null;
  },

  // ── Load ──────────────────────────────────────────────────────────────────

  async load(connectionId: string, token: string): Promise<void> {
    backupsState._connectionId = connectionId;
    backupsState._token = token;
    backupsState.loading = true;
    backupsState.error = null;
    try {
      const { backups } = await import("$lib/api/index.js");
      const result = await backups.listBackups(connectionId, { token });
      if (result.ok) {
        backupsState.items = result.data.backups;
      } else {
        backupsState.error = result.error.error;
      }
    } finally {
      backupsState.loading = false;
    }
  },

  // ── Create ────────────────────────────────────────────────────────────────

  /**
   * Trigger a backup. Returns 202 immediately.
   * Starts a polling loop that refreshes the backup list every 2s until
   * the backup reaches completed or failed.
   */
  async createBackup(
    connectionId: string,
    token: string,
    options: { label?: string; format?: BackupFormat; schema_only?: boolean } = {}
  ): Promise<Backup | null> {
    if (backupsState.isBackupInFlight) return null;

    backupsState.creating = true;
    backupsState.error = null;
    try {
      const { backups } = await import("$lib/api/index.js");
      const result = await backups.createBackup(connectionId, options, { token });
      if (result.ok) {
        // Optimistically prepend the pending backup
        backupsState.items = [result.data, ...backupsState.items];
        // Start polling to track completion
        backupsState.startPolling(connectionId, token);
        return result.data;
      } else {
        backupsState.error = result.error.error;
        return null;
      }
    } finally {
      backupsState.creating = false;
    }
  },

  async deleteBackup(
    connectionId: string,
    backupId: string,
    token: string
  ): Promise<boolean> {
    const { backups } = await import("$lib/api/index.js");
    const result = await backups.deleteBackup(connectionId, backupId, { token });
    if (result.ok) {
      backupsState.items = backupsState.items.filter((b) => b.id !== backupId);
      return true;
    }
    return false;
  },

  // ── Polling ────────────────────────────────────────────────────────────────

  /**
   * Poll the backup list every 2s until no backup is pending/running.
   * Call this after createBackup() or when returning to the backups page
   * with an in-flight backup.
   *
   * Always pair with stopPolling() in a cleanup effect:
   *   $effect(() => {
   *     if (backupsState.isBackupInFlight) backupsState.startPolling(id, token);
   *     return () => backupsState.stopPolling();
   *   });
   */
  startPolling(connectionId: string, token: string): void {
    backupsState.stopPolling();
    backupsState._connectionId = connectionId;
    backupsState._token = token;

    backupsState._pollTimer = setInterval(async () => {
      if (!backupsState._connectionId || !backupsState._token) {
        backupsState.stopPolling();
        return;
      }

      const { backups } = await import("$lib/api/index.js");
      const result = await backups.listBackups(
        backupsState._connectionId,
        { token: backupsState._token }
      );

      if (result.ok) {
        backupsState.items = result.data.backups;
        // Stop polling when no backups are in flight
        if (!backupsState.isBackupInFlight) {
          backupsState.stopPolling();
        }
      }
    }, POLL_INTERVAL_MS);
  },

  stopPolling(): void {
    if (backupsState._pollTimer !== null) {
      clearInterval(backupsState._pollTimer);
      backupsState._pollTimer = null;
    }
  },

  // ── Restore ───────────────────────────────────────────────────────────────

  /**
   * Begin Phase 1 of a restore. Fires the async job and starts polling.
   *
   * When phase 1 completes:
   *   - If has_conflicts: false → automatically advances to phase 2 with
   *     the current restoreStrategy (default: "skip").
   *   - If has_conflicts: true → populates restorePhase1 for the UI to render
   *     a conflict resolution dialog. Call confirmRestore(strategy) to continue.
   */
  async startRestore(
    connectionId: string,
    backupId: string,
    token: string
  ): Promise<boolean> {
    backupsState._connectionId = connectionId;
    backupsState._token = token;
    backupsState.restoring = true;
    backupsState.restoreJob = null;
    backupsState.restorePhase1 = null;
    backupsState.error = null;
    backupsState.stopPolling();

    try {
      const { backups } = await import("$lib/api/index.js");
      // Phase 1: empty body
      const result = await backups.restoreBackup(connectionId, backupId, {}, { token });
      if (!result.ok) {
        backupsState.error = result.error.error;
        backupsState.restoring = false;
        return false;
      }

      backupsState.restoreJob = result.data;
      backupsState._activeJobId = result.data.job_id;

      // Poll the job until it reaches COMPLETED or FAILED
      await backupsState._pollRestoreJob(connectionId, backupId, token);
      return true;
    } catch (err) {
      backupsState.error = err instanceof Error ? err.message : "Restore failed";
      backupsState.restoring = false;
      return false;
    }
  },

  /**
   * Confirm Phase 2 of a restore after the user has resolved conflicts.
   * Call this after startRestore() when restorePhase1.has_conflicts is true.
   */
  async confirmRestore(
    connectionId: string,
    backupId: string,
    token: string,
    strategy: RestoreStrategy
  ): Promise<boolean> {
    if (!backupsState.restorePhase1) return false;

    backupsState.restoreStrategy = strategy;
    backupsState.restoring = true;
    backupsState.error = null;

    try {
      const { backups } = await import("$lib/api/index.js");
      const result = await backups.restoreBackup(
        connectionId,
        backupId,
        {
          strategy,
          restore_session_id: backupsState.restorePhase1.restore_session_id,
          per_row_overrides: null,
        },
        { token }
      );

      if (!result.ok) {
        backupsState.error = result.error.error;
        backupsState.restoring = false;
        return false;
      }

      backupsState.restoreJob = result.data;
      backupsState._activeJobId = result.data.job_id;

      await backupsState._pollRestoreJob(connectionId, backupId, token);
      return true;
    } catch (err) {
      backupsState.error = err instanceof Error ? err.message : "Restore phase 2 failed";
      backupsState.restoring = false;
      return false;
    }
  },

  /**
   * Poll a restore job until COMPLETED or FAILED. Internal helper.
   * Resolves when the job reaches a terminal state.
   */
  async _pollRestoreJob(
    connectionId: string,
    backupId: string,
    token: string
  ): Promise<void> {
    const { backups } = await import("$lib/api/index.js");

    while (true) {
      await new Promise<void>((res) => setTimeout(res, POLL_INTERVAL_MS));

      if (!backupsState._activeJobId) break;

      const result = await backups.getRestoreJobStatus(
        backupsState._activeJobId,
        { token }
      );

      if (!result.ok) {
        backupsState.error = result.error.error;
        backupsState.restoring = false;
        break;
      }

      backupsState.restoreJob = result.data;

      if (result.data.status === "COMPLETED") {
        const phaseResult = result.data.result;

        if (phaseResult && "phase" in phaseResult && phaseResult.phase === 1) {
          // Phase 1 complete
          backupsState.restorePhase1 = phaseResult;

          if (!phaseResult.has_conflicts) {
            // No conflicts — auto-advance to phase 2 with default strategy
            backupsState.restoring = false;
            await backupsState.confirmRestore(
              connectionId,
              backupId,
              token,
              backupsState.restoreStrategy
            );
          } else {
            // Conflicts — wait for user to call confirmRestore()
            backupsState.restoring = false;
          }
        } else {
          // Phase 2 or SQL format complete
          backupsState.restoring = false;
          // Refresh backup list to reflect restored status
          await backupsState.load(connectionId, token);
        }
        break;
      }

      if (result.data.status === "FAILED") {
        backupsState.error = result.data.error ?? "Restore job failed";
        backupsState.restoring = false;
        break;
      }

      // PENDING / PROCESSING — keep polling
    }
  },

  clearRestore(): void {
    backupsState.restoreJob = null;
    backupsState.restorePhase1 = null;
    backupsState.restoring = false;
    backupsState._activeJobId = null;
  },

  // ── Download ──────────────────────────────────────────────────────────────

  /**
   * Resolve all presigned download URLs for a multi-part backup.
   * Returns URLs in order — caller triggers downloads (e.g. window.open per URL
   * or sequential <a download> clicks with a short delay between parts).
   */
  async resolveDownloadUrls(
    connectionId: string,
    backupId: string,
    totalParts: number,
    token: string
  ): Promise<string[]> {
    backupsState.downloadProgress = {
      backupId,
      currentPart: 0,
      totalParts,
      urls: [],
    };

    const { backups } = await import("$lib/api/index.js");
    const urls: string[] = [];

    for (let part = 1; part <= totalParts; part++) {
      if (backupsState.downloadProgress) {
        backupsState.downloadProgress.currentPart = part;
      }
      const result = await backups.getBackupDownloadUrl(connectionId, backupId, { token }, part);
      if (!result.ok) break;
      urls.push(result.data.url);
    }

    backupsState.downloadProgress = null;
    return urls;
  },
});