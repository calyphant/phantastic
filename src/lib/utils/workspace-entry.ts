import { goto } from "$app/navigation";
import { clearAuthTokens } from "#lib/utils/auth-cookies.ts";
import { refreshWorkspaceSession, type RefreshSessionResult } from "#lib/utils/auth-session.ts";

export interface WorkspaceEntryTarget {
  id: string;
  slug: string;
}

let preparedWorkspaceScopeId: string | null = null;

export function hasPreparedWorkspaceScope(workspaceId: string): boolean {
  return preparedWorkspaceScopeId === workspaceId;
}

export type WorkspaceEntryResult =
  | { ok: true; href: string; refresh: Extract<RefreshSessionResult, { ok: true }> }
  | {
      ok: false;
      reason: Exclude<RefreshSessionResult, { ok: true }>["reason"] | "invalid_workspace";
      message: string;
    };

export async function prepareWorkspaceEntry(
  workspace: WorkspaceEntryTarget
): Promise<WorkspaceEntryResult> {
  if (!workspace.id || !workspace.slug) {
    return {
      ok: false,
      reason: "invalid_workspace",
      message: "Choose a valid workspace before entering it.",
    };
  }

  const refresh = await refreshWorkspaceSession(workspace.id);
  if (!refresh.ok) {
    preparedWorkspaceScopeId = null;
    if (
      refresh.reason === "missing_refresh_token" ||
      refresh.reason === "session_invalid" ||
      refresh.reason === "invalid_token_type" ||
      refresh.reason === "validation"
    ) {
      clearAuthTokens();
    }

    return { ok: false, reason: refresh.reason, message: refresh.message };
  }

  preparedWorkspaceScopeId = workspace.id;
  const href = `/w/${workspace.slug}`;
  return { ok: true, href, refresh };
}

export async function enterWorkspace(
  workspace: WorkspaceEntryTarget
): Promise<WorkspaceEntryResult> {
  const entry = await prepareWorkspaceEntry(workspace);
  if (entry.ok) {
    await goto(entry.href, { invalidateAll: true });
  }
  return entry;
}

export function workspaceEntryFailureMessage(
  result: Exclude<WorkspaceEntryResult, { ok: true }>
): string {
  if (result.reason === "workspace_forbidden") {
    return "You do not have access to that workspace anymore. Choose another workspace.";
  }
  if (
    result.reason === "missing_refresh_token" ||
    result.reason === "session_invalid" ||
    result.reason === "invalid_token_type" ||
    result.reason === "validation"
  ) {
    return "Your session expired. Sign in again before opening a workspace.";
  }
  return result.message;
}
