/**
 * Which token a call needs. Account routes reject workspace tokens and workspace routes reject
 * account tokens, both as a hard 403, so a call names its scope instead of guessing one (C5).
 */
export type Scope = { kind: "account" } | { kind: "workspace"; workspaceId: string };

export const ACCOUNT: Scope = { kind: "account" };

export const workspace = (workspaceId: string): Scope => ({ kind: "workspace", workspaceId });

/** How the browser tells our proxy which workspace token to attach. Absent means the account token. */
export const WORKSPACE_HEADER = "x-workspace-id";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isWorkspaceId = (value: string): boolean => UUID.test(value);
