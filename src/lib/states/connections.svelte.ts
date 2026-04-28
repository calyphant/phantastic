/**
 * src/lib/states/connections.svelte.ts
 *
 * Connection keep-alive heartbeat loop and backup download state.
 * The heartbeat prevents cloud databases (Neon, Supabase free tier) from
 * sleeping while the user has the app open.
 *
 * ── Visibility-aware heartbeat ────────────────────────────────────────────────
 * The interval fires every 4 minutes, but only sends when the tab is visible.
 * Additionally, a `visibilitychange` listener fires a beat immediately when the
 * tab becomes visible again — so a DB that slept while the tab was hidden gets
 * a wake ping the moment the user returns, rather than waiting up to 4 minutes
 * for the next interval tick.
 *
 * Usage in a workspace layout:
 *   $effect(() => {
 *     connectionsState.startHeartbeat(connectionId, token);
 *     return () => connectionsState.stopHeartbeat();
 *   });
 */

const HEARTBEAT_INTERVAL_MS = 4 * 60 * 1000; // 4 minutes

export const connectionsState = $state({
  /** Tracks which connectionId the heartbeat is currently running for. */
  heartbeatConnectionId: null as string | null,

  /** Active multi-part backup download progress. */
  backupDownload: null as {
    backupId: string;
    currentPart: number;
    totalParts: number;
    urls: string[];
  } | null,

  _heartbeatTimer: null as ReturnType<typeof setInterval> | null,
  _token: null as string | null,
  /** Bound listener reference kept so removeEventListener can clean it up. */
  _visibilityHandler: null as (() => void) | null,

  /**
   * Start the visibility-aware heartbeat for a connection.
   * Fire-and-forget — returns 202 immediately from the backend.
   *
   * Two triggers:
   *   1. setInterval every 4 minutes (only sends when tab is visible).
   *   2. visibilitychange event — sends immediately when the tab becomes
   *      visible so a DB that slept during a hidden period is woken right away.
   */
  startHeartbeat(connectionId: string, token: string): void {
    connectionsState.stopHeartbeat();
    connectionsState.heartbeatConnectionId = connectionId;
    connectionsState._token = token;

    async function beat(): Promise<void> {
      if (!document.hidden && connectionsState.heartbeatConnectionId) {
        const { connections } = await import("$lib/api/index.js");
        await connections.heartbeatConnection(
          connectionsState.heartbeatConnectionId,
          { token: connectionsState._token ?? "" },
        );
      }
    }

    // Interval-based beat (tabs that stay visible for extended periods)
    connectionsState._heartbeatTimer = setInterval(beat, HEARTBEAT_INTERVAL_MS);

    // Visibility-based beat — fires when user returns to a previously hidden tab
    const onVisibilityChange = () => {
      if (!document.hidden) {
        void beat();
      }
    };
    connectionsState._visibilityHandler = onVisibilityChange;
    document.addEventListener("visibilitychange", onVisibilityChange);
  },

  stopHeartbeat(): void {
    if (connectionsState._heartbeatTimer !== null) {
      clearInterval(connectionsState._heartbeatTimer);
      connectionsState._heartbeatTimer = null;
    }
    if (connectionsState._visibilityHandler !== null) {
      document.removeEventListener("visibilitychange", connectionsState._visibilityHandler);
      connectionsState._visibilityHandler = null;
    }
    connectionsState.heartbeatConnectionId = null;
  },

  /**
   * Resolve all presigned download URLs for a multi-part backup.
   * Returns the array of URLs in order — caller triggers downloads sequentially.
   * Clears state when done.
   */
  async resolveBackupDownloadUrls(
    connectionId: string,
    backupId: string,
    totalParts: number,
    token: string,
  ): Promise<string[]> {
    connectionsState.backupDownload = {
      backupId,
      currentPart: 0,
      totalParts,
      urls: [],
    };

    const { backups } = await import("$lib/api/index.js");
    const urls: string[] = [];

    for (let part = 1; part <= totalParts; part++) {
      if (connectionsState.backupDownload) {
        connectionsState.backupDownload.currentPart = part;
      }
      const result = await backups.getBackupDownloadUrl(connectionId, backupId, { token }, part);
      if (!result.ok) break;
      urls.push(result.data.url);
    }

    connectionsState.backupDownload = null;
    return urls;
  },
});