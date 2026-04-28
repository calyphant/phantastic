/**
 * src/lib/states/connections.svelte.ts
 *
 * Connection keep-alive heartbeat loop and backup download state.
 * The heartbeat prevents cloud databases (Neon, Supabase free tier) from
 * sleeping while the user has the app open.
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

  /**
   * Start the visibility-aware heartbeat for a connection.
   * Fire-and-forget — returns 202 immediately from the backend.
   * Stops automatically when the tab is hidden.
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

    connectionsState._heartbeatTimer = setInterval(beat, HEARTBEAT_INTERVAL_MS);
  },

  stopHeartbeat(): void {
    if (connectionsState._heartbeatTimer !== null) {
      clearInterval(connectionsState._heartbeatTimer);
      connectionsState._heartbeatTimer = null;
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
