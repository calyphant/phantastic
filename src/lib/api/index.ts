/**
 * src/lib/api/index.ts
 *
 * Single entry-point for all Calyphant API calls.
 *
 * Import pattern (preferred — tree-shakeable):
 *   import * as Auth from '$lib/api';          // if you want everything
 *   import { auth, connections, schema } from '$lib/api';
 *
 * Or import domain modules directly for better code splitting:
 *   import * as auth from '$lib/api/auth';
 *   import * as connections from '$lib/api/connections';
 *
 * ─── Quick guide ──────────────────────────────────────────────────────────────
 *
 *   Every domain function returns Promise<ApiResult<T>>.
 *   Check result.ok before using result.data.
 *
 *   import { connections, errors } from '$lib/api';
 *   import { pushToast } from '$lib/states/notifications.svelte';
 *
 *   const result = await connections.createConnection(params, { token });
 *   if (!result.ok) {
 *     const action = errors.getErrorAction(result.error);
 *     if (action === 'reauth') goto('/login');
 *     if (action === 'upgrade') showUpgradeModal();
 *     pushToast({ level: errors.toToastLevel(result.error), title: errors.toUserMessage(result.error) });
 *     return;
 *   }
 *   // result.data is fully typed here
 *   workspaceState.connections = [result.data, ...workspaceState.connections];
 *
 * ─── WS Usage ─────────────────────────────────────────────────────────────────
 *
 *   import { ws } from '$lib/api';
 *   // Inside a Svelte component:
 *   $effect(() => {
 *     const client = ws.createWsClient({
 *       workspaceId,
 *       token,
 *       onEvent: handleWsEvent,
 *       onConnectionChange: (state) => { presenceState.connected = state === 'connected'; },
 *     });
 *     client.connect();
 *     return () => client.disconnect();
 *   });
 */

export * as auth from "./auth.js";
export * as users from "./users.js";
export * as teams from "./teams.js";
export * as connections from "./connections.js";
export * as schema from "./schema.js";
export * as query from "./query.js";
export * as tables from "./tables.js";
export * as migrations from "./migrations.js";
export * as notifications from "./notifications.js";
export * as admin from "./admin.js";
export * as ws from "./ws.js";
export * as errors from "./errors.js";
export * as ai from "./ai.js";
export * as billing from "./billing.js";
export * as backups from "./backups.js";
export * as monitoring from "./monitoring.js";
export * as extensions from "./extensions.js";
export * as system from "./system.js";

// Re-export core transport types so callers don't need to dig into transport.ts
export type {
  ApiResult,
  ApiOk,
  ApiErr,
  ApiError,
  ApiErrorCode,
  ValidationDetail,
} from "./transport.js";

// Re-export all domain types
export type * from "./types.js";

// Legacy compat — existing code using the old apiRequest() utility keeps working
export { apiRequest } from "./transport.js";
