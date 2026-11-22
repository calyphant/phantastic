import type { Client } from "./client";
import { workspaceSlotsApiV1BillingWorkspaceSlotsGet } from "./generated/sdk.gen";
import type { WorkspaceSlotBalanceResponse } from "./generated/types.gen";

export type { WorkspaceSlotBalanceResponse };

/** `GET /billing/workspace-slots`, account scope: how many more workspaces the person may own. */
export async function getWorkspaceSlots(
  client: Client,
  signal?: AbortSignal
): Promise<WorkspaceSlotBalanceResponse> {
  const { data } = await workspaceSlotsApiV1BillingWorkspaceSlotsGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}
