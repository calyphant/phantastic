// src/lib/stores/notifications.svelte.ts
import { createCalyphantApi } from "#lib/api/index.ts";
import { readAccessToken, readAccountAccessToken } from "#lib/utils/auth-cookies.ts";
import { refreshAccountSession } from "#lib/utils/auth-session.ts";

const POLL_MS = 60_000;

function createNotificationsStore() {
  const api = createCalyphantApi({
    getAccessToken: () => readAccountAccessToken() ?? readAccessToken(),
    onAuthFailure: async () => {
      const result = await refreshAccountSession();
      return result.ok ? result.accessToken : null;
    },
  });

  let unreadCount = $state(0);
  let intervalId: ReturnType<typeof setInterval> | undefined;

  async function refresh() {
    const result = await api.platform.notifications.getUnreadCount();
    if (result.ok) unreadCount = result.data.unread;
  }

  function startPolling() {
    if (intervalId !== undefined) return;
    intervalId = setInterval(refresh, POLL_MS);
  }

  function stopPolling() {
    clearInterval(intervalId);
    intervalId = undefined;
  }

  function handleVisibilityChange() {
    if (document.hidden) {
      stopPolling();
    } else {
      refresh();
      startPolling();
    }
  }

  function init(): () => void {
    refresh();
    startPolling();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      stopPolling();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }

  return {
    get unreadCount() {
      return unreadCount;
    },
    refresh,
    init,
  };
}

export const notificationsStore = createNotificationsStore();
