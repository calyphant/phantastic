import { browser } from "$app/env";
import {
  AUDIT_PAGE_DEFAULT,
  browserClient,
  listAudit,
  workspace,
  type AuditFilters,
  type AuditPage,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { workspaceKeys } from "../keys.ts";
import { nextAuditOffset } from "./filters.ts";

/**
 * The audit log as pages of 100 (D2). There is no total: another page is asked for while the last
 * one came back full, up to `AUDIT_MAX_ROWS`. Seeded with the first page the server read for the same filters.
 */
export const auditQuery = (id: string, filters: AuditFilters, seed?: Seed<AuditPage>) => ({
  queryKey: workspaceKeys.audit(id, filters),
  queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
    listAudit(
      browserClient(workspace(id)),
      { ...filters, limit: AUDIT_PAGE_DEFAULT, offset: pageParam },
      signal
    ),
  initialPageParam: 0,
  getNextPageParam: (last: AuditPage, pages: AuditPage[]) => nextAuditOffset(last, pages),
  enabled: browser,
  ...(seed
    ? {
        initialData: { pages: [seed.data], pageParams: [0] },
        initialDataUpdatedAt: Math.min(seed.loadedAt, Date.now()),
      }
    : {}),
});
