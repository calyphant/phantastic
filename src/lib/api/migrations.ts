import type { Client } from "./client";
import { getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet } from "./generated/sdk.gen";
import type { GovernancePolicyReadResponse } from "./generated/types.gen";

export type { GovernancePolicyReadResponse };

// The migrations reads the schema-change flow needs before Phase 6 builds the migrations pages
// (migrations.md). Each takes a workspace-scoped client.

/**
 * `GET /migrations/{id}/governance-policy?include_effective=true`: the policy that applies to a
 * change made from the schema editor. No `environment_id` is sent: environment policies only reach
 * migrations that promotion stamps, so the connection's policy, else the workspace's, is the one
 * the review rules read (Phase 5 D36).
 */
export async function getGovernancePolicy(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<GovernancePolicyReadResponse> {
  const { data } = await getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet(
    {
      client,
      throwOnError: true,
      path: { connection_id: connectionId },
      query: { include_effective: true },
      signal,
    }
  );
  return data;
}
