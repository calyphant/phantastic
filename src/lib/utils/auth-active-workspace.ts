// src/lib/utils/auth-active-workspace.ts
/**
 * Tracks the workspace the user is currently viewing. The refresh timer and the
 * default auth-failure handler need this to mint/refresh the correct
 * workspace-scoped token (a single browser holds at most one active workspace
 * token at a time, for the workspace being viewed).
 */
let activeWorkspaceId: string | null = null;

export function setActiveWorkspaceId(id: string | null): void {
  activeWorkspaceId = id;
}

export function getActiveWorkspaceId(): string | null {
  return activeWorkspaceId;
}
