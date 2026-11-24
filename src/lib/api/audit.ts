import type { Client } from "./client";
import { listWorkspaceAuditApiV1AuditGet } from "./generated/sdk.gen";
import type { AuditListResponse } from "./generated/types.gen";

/** One audit row: a union discriminated by `action`, one member per documented action. */
export type AuditEntry = AuditListResponse["entries"][number];
export type AuditAction = AuditEntry["action"];

/** The server filters (audit.md): each is an exact match, and `since` an ISO timestamp. */
export interface AuditFilters {
  action?: string | null;
  resource_type?: string | null;
  actor_id?: string | null;
  since?: string | null;
}

export interface AuditPage {
  entries: AuditEntry[];
  /** The route returns no total. A full page means there may be more; a short one means not. */
  hasMore: boolean;
}

export const AUDIT_PAGE_DEFAULT = 100;
const AUDIT_PAGE_MAX = 200;

/** The route takes 1 to 200; anything outside is clamped here rather than refused there. */
export const clampAuditLimit = (limit: number): number =>
  Math.min(AUDIT_PAGE_MAX, Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : 1)));

/** `GET /audit`, admin and above, newest first, workspace from the token (D2). */
export async function listAudit(
  client: Client,
  params: AuditFilters & { limit?: number; offset?: number } = {},
  signal?: AbortSignal
): Promise<AuditPage> {
  const limit = clampAuditLimit(params.limit ?? AUDIT_PAGE_DEFAULT);
  const query = {
    limit,
    offset: Math.max(0, params.offset ?? 0),
    ...(params.action ? { action: params.action } : {}),
    ...(params.resource_type ? { resource_type: params.resource_type } : {}),
    ...(params.actor_id ? { actor_id: params.actor_id } : {}),
    ...(params.since ? { since: params.since } : {}),
  };
  const { data } = await listWorkspaceAuditApiV1AuditGet({
    client,
    throwOnError: true,
    query,
    signal,
  });
  return { entries: data.entries, hasMore: data.entries.length === limit };
}
