import { onlineManager, type QueryClient } from "@tanstack/svelte-query";
import { onNetworkFailure, setOfflineGate } from "#lib/api/index.ts";
import type { Connectivity } from "./connectivity.svelte.ts";

/**
 * Tie the tab's work to the connection, so nothing fails because the connection dropped and
 * nothing has to be reloaded when it comes back:
 *
 * - calls through `browserClient` wait while offline and go out on return (`setOfflineGate`);
 * - a call that got no answer makes the monitor check the site (`onNetworkFailure`);
 * - TanStack Query follows the monitor, not `navigator.onLine`: queries and not-yet-sent
 *   mutations pause offline and resume on return (its `networkMode: "online"`);
 * - on return every query is marked stale and the ones on screen are read again, since events
 *   sent while the tab was away never arrived;
 * - a reload would throw the page away with nothing to load in its place, so `guardReload` keeps
 *   it while offline.
 *
 * Returns the teardown. Browser only (C19).
 */
export function holdWhileOffline(monitor: Connectivity, queryClient: QueryClient): () => void {
  const release = monitor.start();
  setOfflineGate((signal) => monitor.whenOnline(signal));
  const stopFailures = onNetworkFailure(() => monitor.reportFailure());
  onlineManager.setEventListener((setOnline) => {
    setOnline(monitor.online);
    return monitor.subscribe(setOnline);
  });
  const stopRefresh = monitor.subscribe((online) => {
    if (online) void queryClient.invalidateQueries();
  });
  const stopGuard = guardReload(monitor);
  return () => {
    stopGuard();
    stopRefresh();
    stopFailures();
    setOfflineGate(null);
    // Back to TanStack's own listener, so a later client is not tied to a released monitor.
    onlineManager.setEventListener((setOnline) => {
      const update = () => setOnline(navigator.onLine);
      window.addEventListener("online", update);
      window.addEventListener("offline", update);
      return () => {
        window.removeEventListener("online", update);
        window.removeEventListener("offline", update);
      };
    });
    release();
  };
}

/** F5, Ctrl+R and Cmd+R, with or without Shift (a hard reload). */
export function isReloadShortcut(event: KeyboardEvent): boolean {
  if (event.key === "F5") return true;
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "r";
}

/**
 * Keep the page while offline. A page cannot switch off the browser's own reload button or menu,
 * so this does the two things it can: the reload shortcuts do nothing, and any other reload or
 * close asks first (the browser's own "changes may not be saved" prompt, shown once the person has
 * interacted with the page). Online, both step aside. Returns the teardown.
 */
export function guardReload(monitor: Pick<Connectivity, "online">): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (monitor.online || !isReloadShortcut(event)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onUnload = (event: BeforeUnloadEvent) => {
    if (monitor.online) return;
    event.preventDefault();
    // Older browsers show the prompt only when this is set.
    event.returnValue = "";
  };
  window.addEventListener("keydown", onKey, { capture: true });
  window.addEventListener("beforeunload", onUnload);
  return () => {
    window.removeEventListener("keydown", onKey, { capture: true });
    window.removeEventListener("beforeunload", onUnload);
  };
}
