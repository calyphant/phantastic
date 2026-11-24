import { workspace } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";
import { workspaceKeys } from "#lib/features/workspace/keys.ts";

// The connection reads, under the workspace's scope and the `connections` area, so the
// invalidation map's `connection_lifecycle_changed` and `connection_capabilities_changed` rows
// refresh them with no new entry (task 5). Nothing secret is ever part of a key (D16).

export const connectionsKeys = {
  /** Every page of the list; `list(ws)` with no page is the prefix that invalidates them all. */
  list: (workspaceId: string) => scopedKey(workspace(workspaceId), "connections", "list"),
  detail: (workspaceId: string, connectionId: string) =>
    scopedKey(workspace(workspaceId), "connections", "detail", connectionId),
  /** The board's summary, so the list's "Needs attention" and the board share one read (D12). */
  attention: (workspaceId: string) => workspaceKeys.board(workspaceId, "summary"),
};
