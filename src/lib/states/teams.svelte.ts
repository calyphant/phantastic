/**
 * src/lib/states/teams.svelte.ts
 *
 * Workspace members, invite flow, and share links.
 * Invalidated by WS `member_joined` and `member_left` events.
 */

import type { WorkspaceMember, ShareLink } from "$lib/api/types.js";

export const teamsState = $state({
  members: [] as WorkspaceMember[],
  shareLinks: [] as ShareLink[],
  loading: false,
  error: null as string | null,

  _workspaceId: null as string | null,
  _token: null as string | null,

  async loadMembers(workspaceId: string, token: string): Promise<void> {
    teamsState._workspaceId = workspaceId;
    teamsState._token = token;
    teamsState.loading = true;
    teamsState.error = null;
    try {
      const { teams } = await import("$lib/api/index.js");
      const result = await teams.listMembers(workspaceId, { token });
      if (result.ok) {
        teamsState.members = result.data.members;
      } else {
        teamsState.error = result.error.error;
      }
    } finally {
      teamsState.loading = false;
    }
  },

  async loadShareLinks(workspaceId: string, token: string): Promise<void> {
    const { teams } = await import("$lib/api/index.js");
    const result = await teams.listShareLinks(workspaceId, { token });
    if (result.ok) {
      teamsState.shareLinks = result.data;
    }
  },

  /**
   * Remove a share link from local state immediately (optimistic).
   * Called after revokeShareLink() succeeds, or when WS `share_link_revoked` fires
   * for a link the current user can see in the list.
   */
  removeShareLink(token: string): void {
    teamsState.shareLinks = teamsState.shareLinks.filter((l) => l.token !== token);
  },

  /**
   * Called by presence.svelte.ts on `member_joined` and `member_left` WS events.
   */
  invalidateMembers(): void {
    if (teamsState._workspaceId && teamsState._token) {
      void teamsState.loadMembers(teamsState._workspaceId, teamsState._token);
    }
  },
});
