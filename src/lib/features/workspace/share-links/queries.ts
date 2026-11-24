import {
  browserClient,
  listShareLinks,
  workspace,
  type ShareLinkResponse,
} from "#lib/api/index.ts";
import type { Seed } from "#lib/features/account/queries.ts";
import { seedFromLoad } from "#lib/features/query/seed.ts";
import { workspaceKeys } from "../keys.ts";

/**
 * The workspace's share links (admin and owner). The rows carry the secret `share_url` and token:
 * they are held in this one cache entry under the workspace's key and shown only through
 * `CopySecret`; the token is never part of a key (D6).
 */
export const shareLinksQuery = (id: string, seed?: Seed<ShareLinkResponse[]>) => ({
  queryKey: workspaceKeys.shareLinks(id),
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    listShareLinks(browserClient(workspace(id)), id, signal),
  ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
});
