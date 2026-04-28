import type { WorkspaceEvent } from "$lib/utils/pubsub";

export const presenceState = $state({
  connected: false,
  connecting: false,
  lastEvent: null as WorkspaceEvent | null,
  events: [] as WorkspaceEvent[],
});
