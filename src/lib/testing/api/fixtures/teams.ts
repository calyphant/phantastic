import type { WorkspaceRole, WorkspaceSummary } from "#lib/api/generated/types.gen.ts";

const workspaceFor = (role: WorkspaceRole, digit: string): WorkspaceSummary => ({
  id: `${digit.repeat(8)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(12)}`,
  name: `${role[0].toUpperCase()}${role.slice(1)} workspace`,
  slug: `${role}-workspace`,
  subdomain: null,
  role,
  billing_tier: "team",
  created_at: "2026-01-03T10:00:00Z",
});

/**
 * One workspace per role, as `GET /workspaces` lists them for the signed-in user. Typed as a full
 * record so a role added to `WorkspaceRole` fails `pnpm check` until it has a fixture.
 */
export const workspaces = {
  owner: workspaceFor("owner", "a"),
  admin: workspaceFor("admin", "b"),
  editor: workspaceFor("editor", "c"),
  viewer: workspaceFor("viewer", "d"),
} satisfies Record<WorkspaceRole, WorkspaceSummary>;
