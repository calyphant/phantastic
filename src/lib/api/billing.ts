import type { Client } from "./client";
import {
  aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet,
  limitsApiV1BillingLimitsWorkspaceIdGet,
  workspaceSlotsApiV1BillingWorkspaceSlotsGet,
} from "./generated/sdk.gen";
import type {
  AiCreditBalanceResponse,
  LimitsResponse,
  WorkspaceSlotBalanceResponse,
} from "./generated/types.gen";

export type { AiCreditBalanceResponse, LimitsResponse, WorkspaceSlotBalanceResponse };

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

/** `GET /billing/limits/{id}`, any member: the plan's tier, features and numeric limits. */
export async function getWorkspaceLimits(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<LimitsResponse> {
  const { data } = await limitsApiV1BillingLimitsWorkspaceIdGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data;
}

/**
 * `GET /billing/workspace/{id}/ai-credits`, owner and admin. A member below admin gets `403
 * INSUFFICIENT_ROLE`; a non-member or a missing or inactive workspace gets `404` (billing.md, D13).
 * Both propagate: the caller decides what a refusal hides.
 */
export async function getAiCredits(
  client: Client,
  workspaceId: string,
  signal?: AbortSignal
): Promise<AiCreditBalanceResponse> {
  const { data } = await aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet({
    client,
    throwOnError: true,
    path: { workspace_id: workspaceId },
    signal,
  });
  return data;
}
