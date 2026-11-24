import type { AuditFilters, AuditPage } from "#lib/api/index.ts";

// The audit filters live in the URL (task 47), so a reload or a shared link keeps them. Each is an
// exact match on the server (D2); `since` is the start of a local day as an ISO timestamp.

const KEYS = ["action", "resource_type", "actor_id", "since"] as const;

/** The filters a URL carries; an empty or missing one is no filter. */
export function filtersOf(params: URLSearchParams): AuditFilters {
  const filters: AuditFilters = {};
  for (const key of KEYS) {
    const value = params.get(key)?.trim();
    if (value) filters[key] = value;
  }
  return filters;
}

/** The query string for a set of filters, in a fixed order. */
export function searchOf(filters: AuditFilters): string {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** The resource types the documented actions name (audit.md). Legacy rows may carry others. */
export const RESOURCE_TYPES = [
  "connection",
  "migration",
  "backup",
  "table",
  "table_row",
  "workspace",
  "support_access_grant",
  "account_recovery_case",
  "user",
  "api_key",
  "payment",
  "feature_flag",
  "system_flag",
  "system_setting",
  "extension_catalog",
  "admin_diagnostics",
] as const;

/**
 * The most rows the audit page holds and renders (C28). Past it, Load more stops and the page asks
 * for narrower filters, which the server applies exactly, rather than growing the list unbounded.
 */
export const AUDIT_MAX_ROWS = 1000;

const loaded = (pages: readonly Pick<AuditPage, "entries">[]) =>
  pages.reduce((n, page) => n + page.entries.length, 0);

/** The offset of the next page, or `undefined` after a short page or at the row bound. */
export function nextAuditOffset(
  last: Pick<AuditPage, "hasMore">,
  pages: readonly Pick<AuditPage, "entries">[]
): number | undefined {
  const count = loaded(pages);
  return last.hasMore && count < AUDIT_MAX_ROWS ? count : undefined;
}

/** True when paging stopped at the bound while the server still had more. */
export function auditCapped(pages: readonly Pick<AuditPage, "entries" | "hasMore">[]): boolean {
  const last = pages.at(-1);
  return last !== undefined && last.hasMore && loaded(pages) >= AUDIT_MAX_ROWS;
}
