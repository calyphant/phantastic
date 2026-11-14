import { isWorkspaceId, type Scope } from "#lib/api/index.ts";

/**
 * Backend routes the browser may reach through `/api/v1/*`, which is the only place a token is
 * attached on its behalf. Left out on purpose: `auth/*` (it handles tokens, so it has its own
 * endpoints under `/api/session`), `internal/*` (server to server) and the health routes.
 *
 * Add a prefix only when a screen needs the route.
 */
const ALLOWED: readonly RegExp[] = [
  /^users\//,
  /^teams\//,
  /^billing\//,
  /^connections(\/|$)/,
  /^tables\//,
  /^query\//,
  /^schema\//,
  /^migrations\//,
  /^monitoring\//,
  /^notifications(\/|$)/,
  /^backups(\/|$)/,
  /^extensions(\/|$)/,
  /^ai\//,
  /^audit(\/|$)/,
];

/** Whether the browser may call `path` (relative to `/api/v1/`) with this scope. The backend stays the gate. */
export function isAllowed(path: string, scope: Scope): boolean {
  const parts = path.split("/");
  if (parts.some((part) => part === ".." || part === "." || part === "")) return false;
  if (scope.kind === "workspace" && !isWorkspaceId(scope.workspaceId)) return false;
  return ALLOWED.some((pattern) => pattern.test(path));
}
