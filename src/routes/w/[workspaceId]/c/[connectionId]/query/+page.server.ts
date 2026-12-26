import {
  getDefaultSchema,
  getPreferences,
  getQueryHistory,
  getSchemaEpochs,
  listSavedQueries,
} from "#lib/api/index.ts";
import { settle } from "#lib/features/workspace/settled.ts";
import type { PageServerLoad } from "./$types";

/**
 * Loads the SQL editor's initial state (Phase 7 D2, D9, D15, Q97). Authenticated share-link guests
 * are allowed read access to `/query` and fall back to the default row limit of 100 without asking
 * for account preferences.
 */
export const load: PageServerLoad = async ({ locals, params, parent }) => {
  const { access } = await parent();
  const wsClient = locals.session.workspaceClient(params.workspaceId);
  const accountClient = access === "guest" ? null : locals.session.client({ kind: "account" });

  const [defaults, prefs, history, saved] = await Promise.all([
    settle(() => getDefaultSchema(wsClient, params.workspaceId)),
    accountClient ? settle(() => getPreferences(accountClient)) : Promise.resolve(null),
    settle(() => getQueryHistory(wsClient, params.connectionId, { limit: 50, offset: 0 })),
    settle(() => listSavedQueries(wsClient, params.connectionId)),
  ]);

  const defaultSchema = defaults.ok ? (defaults.data.default_schema ?? "public") : "public";
  const epochs = await settle(() => getSchemaEpochs(wsClient, params.connectionId, defaultSchema));

  return {
    defaultSchema,
    baseSchemaEpoch: epochs.ok ? (epochs.data.schema_epoch ?? null) : null,
    queryLimit: prefs && prefs.ok ? prefs.data.query_limit : 100,
    history: history.ok ? history.data.history : [],
    historyFailed: !history.ok,
    saved: saved.ok ? saved.data.saved : [],
    savedFailed: !saved.ok,
  };
};
