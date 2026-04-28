import { presenceState } from "$lib/states/presence.svelte";

export type WorkspaceEvent = {
  event: string;
  workspace_id: string;
  entity_id: string | null;
  role: string | null;
};

export function connectWorkspaceSocket(workspaceId: string, token: string) {
  const ws = new WebSocket(
    `/api/v1/teams/workspaces/${workspaceId}/ws?token=${token}`,
  );
  presenceState.connecting = true;

  ws.onopen = () => {
    presenceState.connecting = false;
    presenceState.connected = true;
  };

  ws.onmessage = (ev) => {
    const payload = JSON.parse(ev.data) as WorkspaceEvent;
    presenceState.lastEvent = payload;
    presenceState.events = [payload, ...presenceState.events].slice(0, 100);
  };

  ws.onclose = () => {
    presenceState.connected = false;
    presenceState.connecting = false;
  };

  return ws;
}
