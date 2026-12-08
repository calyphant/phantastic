import type { Client } from "./client";
import {
  getStorageSummaryApiV1BackupsStorageSummaryGet,
  listBackupsApiV1BackupsConnectionIdGet,
} from "./generated/sdk.gen";
import type {
  BackupListItem,
  StoragePoolUsage,
  StorageSummaryResponse,
} from "./generated/types.gen";

export type { BackupListItem, StoragePoolUsage, StorageSummaryResponse };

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

/**
 * Completed backups of one connection, newest first as the server orders them (backups.md), for
 * the backup step a migration gate asks for (Phase 6 D12). Only `completed` rows can be named in
 * `backup_id`; the freshness the gate wants is the server's answer, never computed here.
 */
export async function listCompletedBackups(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<BackupListItem[]> {
  const { data } = await listBackupsApiV1BackupsConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { limit: 50, offset: 0 },
    signal,
  });
  return data.backups.filter((backup) => backup.status === "completed");
}
