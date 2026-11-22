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
  // Staff routes: the backend refuses anyone who is not a superadmin.
  /^admin\//,
  // Support staff (`access-requests`, `session`, `account-recovery`). `session*` is fenced to the
  // support token in the proxy itself (`supportOnly`).
  /^support\//,
  // Workspace settings outside `teams/` (support access, for owners and admins).
  /^workspaces\//,
];

/**
 * The path as it goes upstream, each segment encoded again. SvelteKit hands the proxy a decoded
 * path, and a URL parser treats `\` and `%2e%2e` as separators and dot segments: decoded
 * `users/x\..\..\auth/login` or `users/%2e%2e/auth/login` would pass `isAllowed`, then resolve
 * to `auth/login` when fetched. Encoding makes the upstream see exactly the segments that were
 * checked (archive entry `proxy-decoded-path-resolves-past-allowlist.md`).
 */
export const upstreamPath = (path: string): string =>
  path.split("/").map(encodeURIComponent).join("/");

/** Paths that take the support session token and no other (support.md, Authentication). */
export const supportOnly = (path: string): boolean => /^support\/session(\/|$)/.test(path);

/** Paths that take the staff member's own account token, even while viewing as another user. */
export const staffOnly = (path: string): boolean =>
  /^admin\//.test(path) || (/^support\//.test(path) && !supportOnly(path));

/** Whether the browser may call `path` (relative to `/api/v1/`) with this scope. The backend stays the gate. */
export function isAllowed(path: string, scope: Scope): boolean {
  const parts = path.split("/");
  if (parts.some((part) => part === ".." || part === "." || part === "")) return false;
  if (scope.kind === "workspace" && !isWorkspaceId(scope.workspaceId)) return false;
  return ALLOWED.some((pattern) => pattern.test(path));
}
