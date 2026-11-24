import { browser } from "$app/env";
import {
  browserClient,
  listConnections,
  workspace,
  type ConnectionPage,
  type ConnectionResponse,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { connectionsKeys } from "../keys.ts";

/** The largest page `GET /connections` serves. */
export const CONNECTIONS_PAGE = 100;

/**
 * The offset of the next page, or `undefined` once every connection is loaded. It reads `total`,
 * so the first page is never taken for the whole list (D13, archive entry
 * `first-page-read-as-whole-list.md`).
 */
export function nextOffset(last: ConnectionPage, pages: readonly ConnectionPage[]) {
  const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
  if (last.items.length === 0) return undefined;
  return loaded < last.total ? loaded : undefined;
}

/** Every loaded connection, newest first as the API orders them, each once. */
export function flatten(pages: readonly ConnectionPage[]): ConnectionResponse[] {
  const seen = new Set<string>();
  const out: ConnectionResponse[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

export const connectionsListQuery = (id: string, seed?: Seed<ConnectionPage>) => ({
  queryKey: connectionsKeys.list(id),
  queryFn: ({ pageParam, signal }: { pageParam: number; signal: AbortSignal }) =>
    listConnections(
      browserClient(workspace(id)),
      { limit: CONNECTIONS_PAGE, offset: pageParam },
      signal
    ),
  initialPageParam: 0,
  getNextPageParam: (last: ConnectionPage, pages: ConnectionPage[]) => nextOffset(last, pages),
  enabled: browser,
  ...(seed
    ? {
        initialData: { pages: [seed.data], pageParams: [0] },
        initialDataUpdatedAt: Math.min(seed.loadedAt, Date.now()),
      }
    : {}),
});
