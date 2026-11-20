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

/** One stable key per scope, for caches, cookie names and query keys. */
export const scopeKey = (scope: Scope): string =>
  scope.kind === "account" ? "account" : scope.workspaceId;

/**
 * A cookie the browser may read, next to each httpOnly access token: the second (Unix time) at
 * which that token expires. It is not a secret. The browser uses it to refresh ahead of expiry,
 * under one lock, instead of letting parallel requests each spend the single-use refresh token.
 */
export const expiryCookie = (scope: Scope): string => `caly_exp_${scopeKey(scope)}`;
