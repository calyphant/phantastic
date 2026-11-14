# src/lib/utils/workspace-entry.ts

- WorkspaceEntryTarget · interface · L5-L8 — interface WorkspaceEntryTarget
- hasPreparedWorkspaceScope · function · L12-L14 — function hasPreparedWorkspaceScope(workspaceId: string): boolean
- WorkspaceEntryResult · type · L16-L22 — type WorkspaceEntryResult = | { ok: true; href: string; refresh: Extract<RefreshSessionResult, { ok: true }> } | { ok: false; reason: Exclude<RefreshSessionResult, { ok: true }>["reason"] | "invalid_workspace"; message: string; };
- prepareWorkspaceEntry · function · L24-L53 — async function prepareWorkspaceEntry( workspace: WorkspaceEntryTarget ): Promise<WorkspaceEntryResult>
- enterWorkspace · function · L55-L63 — async function enterWorkspace( workspace: WorkspaceEntryTarget ): Promise<WorkspaceEntryResult>
- workspaceEntryFailureMessage · function · L65-L80 — function workspaceEntryFailureMessage( result: Exclude<WorkspaceEntryResult, { ok: true }> ): string
