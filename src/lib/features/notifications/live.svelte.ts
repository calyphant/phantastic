import type { QueryClient } from "@tanstack/svelte-query";
import { browser } from "$app/env";
import { notificationsKeys } from "./keys.ts";

// When the unread count is read again (task 41): on focus and when the browser comes back
// online, besides after every action (actions.svelte.ts) and on the workspace socket's events
// (realtime/invalidation.ts). However many components ask, one set of listeners is added, and the
// last one to leave removes them (C18).

let holders = 0;
let teardown: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Bursts of focus and online events collapse into one read. */
const DEBOUNCE_MS = 250;

export function watchUnread(queryClient: QueryClient): () => void {
  if (!browser) return () => {};
  holders += 1;
  if (holders === 1) {
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void queryClient.invalidateQueries({ queryKey: notificationsKeys.all() });
      }, DEBOUNCE_MS);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", onVisible);
    teardown = () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
      timer = null;
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders === 0) {
      teardown?.();
      teardown = null;
    }
  };
}

/** For specs: how many components hold the listeners. */
export const unreadHolders = () => holders;
