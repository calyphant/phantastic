import { browserClient, sendHeartbeat, workspace } from "#lib/api/index.ts";

/** connections.md, `POST /{id}/heartbeat`: every 4 minutes while the tab is visible. */
export const HEARTBEAT_MS = 4 * 60 * 1000;

export interface HeartbeatTarget {
  workspaceId: string;
  connectionId: string;
}

export interface HeartbeatSeams {
  send?: (target: HeartbeatTarget, signal: AbortSignal) => Promise<unknown>;
  doc?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
}

const post = ({ workspaceId, connectionId }: HeartbeatTarget, signal: AbortSignal) =>
  sendHeartbeat(browserClient(workspace(workspaceId)), connectionId, signal);

/**
 * The open tab keeps a sleeping cloud database awake (task 8). Silent: no retry, no UI, no error
 * shown; the next beat covers a miss. One `visibilitychange` listener; a hidden tab sends
 * nothing and coming back sends one at once. Call `start` from an `$effect` (never during SSR) and
 * return its teardown, so a connection change stops the old timer before the new one starts.
 */
export function createHeartbeat(target: HeartbeatTarget, seams: HeartbeatSeams = {}) {
  const send = seams.send ?? post;
  let timer: ReturnType<typeof setInterval> | undefined;
  let flight: AbortController | null = null;
  let running = false;

  const beat = () => {
    if (flight) return;
    const controller = new AbortController();
    flight = controller;
    send(target, controller.signal)
      .catch(() => {
        // Best effort (connections.md): a failed beat says nothing to the person.
      })
      .finally(() => {
        if (flight === controller) flight = null;
      });
  };

  const arm = () => {
    clearInterval(timer);
    beat();
    timer = setInterval(beat, HEARTBEAT_MS);
  };

  const disarm = () => {
    clearInterval(timer);
    timer = undefined;
    flight?.abort();
    flight = null;
  };

  return {
    start(): () => void {
      const doc = seams.doc ?? (typeof document === "undefined" ? null : document);
      if (!doc || running) return () => {};
      running = true;
      const onVisibility = () => (doc.visibilityState === "visible" ? arm() : disarm());
      doc.addEventListener("visibilitychange", onVisibility);
      if (doc.visibilityState === "visible") arm();
      return () => {
        running = false;
        doc.removeEventListener("visibilitychange", onVisibility);
        disarm();
      };
    },
  };
}
