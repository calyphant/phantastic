import type { Client } from "./client";
import { getStorageSummaryApiV1BackupsStorageSummaryGet } from "./generated/sdk.gen";
import type { StoragePoolUsage, StorageSummaryResponse } from "./generated/types.gen";

export type { StoragePoolUsage, StorageSummaryResponse };

/**
 * `GET /backups/storage/summary`, admin and above (backups.md): the workspace's backup storage in
 * Calyphant's pool and in external buckets, against the plan's limit.
 */
export async function getStorageSummary(
  client: Client,
  signal?: AbortSignal
): Promise<StorageSummaryResponse> {
  const { data } = await getStorageSummaryApiV1BackupsStorageSummaryGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}
