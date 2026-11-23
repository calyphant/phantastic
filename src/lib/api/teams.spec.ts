import { HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  acceptInvite,
  changeMemberRole,
  createApiClient,
  createShareLink,
  deleteWorkspace,
  getAiCredits,
  getDefaultSchema,
  getSecurityPolicy,
  getStorageSummary,
  getWorkspaceLimits,
  getWorkspaceSummary,
  inviteMember,
  isApiError,
  leaveMembership,
  listInvites,
  listMembers,
  listShareLinks,
  listSupportAccess,
  removeMember,
  removeWorkspaceCaBundle,
  renameWorkspace,
  resendInvite,
  resolveWorkspace,
  revokeInvite,
  revokeShareLink,
  revokeSupportAccess,
  setDefaultSchema,
  setSubdomain,
  transferOwnership,
  updateSecurityPolicy,
  uploadWorkspaceCaBundle,
} from "#lib/api/index.ts";
import {
  aiCreditsFor,
  grantsFor,
  invitesFor,
  rosterFor,
  shareLinksFor,
  storageSummary,
  summaryFor,
  teamLimits,
  workspaces,
} from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Each Phase 2 wrapper sends the documented method, path and body and reads the documented
// answer (tasks 1, 3, 4, 5 and 7). The paths come from the generated operations through
// `handle()`, so a handler that matches proves the route.

const client = createApiClient({ baseUrl: "http://api.test" });
const WS = workspaces.owner.id;

/** Records each request's method, path and JSON body. */
function capture() {
  const seen: { method: string; path: string; body: unknown }[] = [];
  return {
    seen,
    async take({ request }: ResolverInfo) {
      const text = await request.clone().text();
      seen.push({
        method: request.method,
        path: new URL(request.url).pathname,
        body: text ? JSON.parse(text) : null,
      });
    },
  };
}

describe("workspace settings wrappers", () => {
  it("rename, delete, resolve and subdomain", async () => {
    const c = capture();
    server.use(
      handle(op.renameWorkspaceApiV1TeamsWorkspacesWorkspaceIdPatch, async (info) => {
        await c.take(info);
        return { id: WS, name: "New", slug: "new", changed: true, subdomain: null };
      }),
      handle(op.deleteWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdDelete, async (info) => {
        await c.take(info);
        return undefined;
      }),
      handle(op.resolveWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdResolveGet, () => ({
        workspace_id: WS,
        subdomain: "acme",
        redirect_url: "https://acme.calyphant.test",
      })),
      handle(
        op.updateWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdSubdomainPatch,
        async (info) => {
          await c.take(info);
          return { subdomain: "acme", updated: true };
        }
      )
    );
    expect((await renameWorkspace(client, WS, "New")).changed).toBe(true);
    await deleteWorkspace(client, WS);
    expect((await resolveWorkspace(client, WS)).subdomain).toBe("acme");
    await setSubdomain(client, WS, null);
    expect(c.seen).toEqual([
      { method: "PATCH", path: `/api/v1/teams/workspaces/${WS}`, body: { name: "New" } },
      { method: "DELETE", path: `/api/v1/teams/workspaces/${WS}`, body: null },
      {
        method: "PATCH",
        path: `/api/v1/teams/workspaces/${WS}/subdomain`,
        body: { subdomain: null },
      },
    ]);
  });

  it("security policy, default schema and CA bundle", async () => {
    const c = capture();
    const policy = {
      workspace_id: WS,
      require_ca_bundle_pinned: false,
      require_verify_full_on_connections: false,
      ca_bundle_fingerprint: null,
    };
    server.use(
      handle(
        op.getWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyGet,
        () => policy
      ),
      handle(
        op.updateWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyPatch,
        async (info) => {
          await c.take(info);
          return {
            ...policy,
            require_verify_full_on_connections: true,
            changed_fields: ["require_verify_full_on_connections"],
          };
        }
      ),
      handle(op.getWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaGet, () => ({
        workspace_id: WS,
        default_schema: null,
      })),
      handle(
        op.updateWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaPatch,
        async (info) => {
          await c.take(info);
          return { workspace_id: WS, default_schema: "app" };
        }
      ),
      handle(
        op.uploadWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundlePost,
        async (info) => {
          await c.take(info);
          return { workspace_id: WS, ca_bundle_fingerprint: "sha256:ab" };
        }
      ),
      handle(
        op.removeWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundleDelete,
        () => ({ workspace_id: WS, ca_bundle_fingerprint: null })
      )
    );
    expect((await getSecurityPolicy(client, WS)).require_ca_bundle_pinned).toBe(false);
    const updated = await updateSecurityPolicy(client, WS, {
      require_verify_full_on_connections: true,
      require_ca_bundle_pinned: null,
    });
    expect(updated.changed_fields).toEqual(["require_verify_full_on_connections"]);
    expect((await getDefaultSchema(client, WS)).default_schema).toBeNull();
    await setDefaultSchema(client, WS, "app");
    expect((await uploadWorkspaceCaBundle(client, WS, "PEM")).ca_bundle_fingerprint).toBe(
      "sha256:ab"
    );
    expect((await removeWorkspaceCaBundle(client, WS)).ca_bundle_fingerprint).toBeNull();
    expect(c.seen.map((s) => s.body)).toEqual([
      { require_verify_full_on_connections: true, require_ca_bundle_pinned: null },
      { default_schema: "app" },
      { pem: "PEM" },
    ]);
  });
});

describe("members and invites", () => {
  it("lists, changes, removes, transfers and leaves", async () => {
    const c = capture();
    const target = rosterFor("owner")[2]!.user_id;
    server.use(
      handle(op.listWorkspaceMembersApiV1TeamsWorkspacesWorkspaceIdMembersGet, () => ({
        members: rosterFor("owner"),
      })),
      handle(
        op.updateMemberRoleApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdPatch,
        async (info) => {
          await c.take(info);
          return { updated: true };
        }
      ),
      handle(
        op.removeWorkspaceMemberApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdDelete,
        async (info) => {
          await c.take(info);
          return undefined;
        }
      ),
      handle(
        op.transferWorkspaceOwnerApiV1TeamsWorkspacesWorkspaceIdTransferOwnershipPost,
        async (info) => {
          await c.take(info);
          return { workspace_id: WS, new_owner: target, transferred: true };
        }
      ),
      handle(op.leaveWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdLeaveDelete, async (info) => {
        await c.take(info);
        return undefined;
      })
    );
    expect(await listMembers(client, WS)).toHaveLength(4);
    await changeMemberRole(client, WS, target, "editor");
    await removeMember(client, WS, target);
    expect((await transferOwnership(client, WS, target)).transferred).toBe(true);
    await leaveMembership(client, WS);
    expect(c.seen).toEqual([
      {
        method: "PATCH",
        path: `/api/v1/teams/workspaces/${WS}/members/${target}`,
        body: { role: "editor" },
      },
      { method: "DELETE", path: `/api/v1/teams/workspaces/${WS}/members/${target}`, body: null },
      {
        method: "POST",
        path: `/api/v1/teams/workspaces/${WS}/transfer-ownership`,
        body: { target_user_id: target },
      },
      { method: "DELETE", path: `/api/v1/teams/workspaces/${WS}/leave`, body: null },
    ]);
  });

  it("invites, lists, resends, revokes and accepts", async () => {
    const c = capture();
    const invite = invitesFor()[0]!;
    server.use(
      handle(op.inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost, async (info) => {
        await c.take(info);
        return { email: "x@example.com", expires_at: invite.expires_at, token: "secret" };
      }),
      handle(op.listWorkspaceInvitesApiV1TeamsWorkspacesWorkspaceIdInvitesGet, () => ({
        invites: invitesFor(),
      })),
      handle(
        op.resendWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdResendPost,
        async (info) => {
          await c.take(info);
          return { id: invite.id, email: invite.email, expires_at: invite.expires_at };
        }
      ),
      handle(
        op.revokeWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdDelete,
        async (info) => {
          await c.take(info);
          return undefined;
        }
      ),
      handle(op.acceptWorkspaceInviteApiV1TeamsInvitesTokenAcceptPost, async (info) => {
        await c.take(info);
        return { workspace_id: WS, role: "viewer" as const };
      })
    );
    expect((await inviteMember(client, WS, { email: "x@example.com", role: "viewer" })).token).toBe(
      "secret"
    );
    expect(await listInvites(client, WS)).toHaveLength(3);
    await resendInvite(client, WS, invite.id);
    await revokeInvite(client, WS, invite.id);
    expect((await acceptInvite(client, "tok")).workspace_id).toBe(WS);
    expect(c.seen.map((s) => [s.method, s.path, s.body])).toEqual([
      ["POST", `/api/v1/teams/workspaces/${WS}/invite`, { email: "x@example.com", role: "viewer" }],
      ["POST", `/api/v1/teams/workspaces/${WS}/invites/${invite.id}/resend`, null],
      ["DELETE", `/api/v1/teams/workspaces/${WS}/invites/${invite.id}`, null],
      ["POST", "/api/v1/teams/invites/tok/accept", null],
    ]);
  });

  it("passes a refusal through as an ApiError with its detail", async () => {
    server.use(
      handle(op.acceptWorkspaceInviteApiV1TeamsInvitesTokenAcceptPost, () =>
        HttpResponse.json({ detail: "Invite has expired." }, { status: 400 })
      )
    );
    const error = await acceptInvite(client, "tok").catch((e: unknown) => e);
    expect(isApiError(error) && error.status === 400 && error.detail).toBe("Invite has expired.");
  });
});

describe("share links", () => {
  it("lists, creates and revokes by token in the path (D6)", async () => {
    const c = capture();
    server.use(
      handle(op.listWorkspaceShareLinksApiV1TeamsWorkspacesWorkspaceIdShareLinksGet, () => ({
        share_links: shareLinksFor(WS),
      })),
      handle(
        op.createWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksPost,
        async (info) => {
          await c.take(info);
          return shareLinksFor(WS)[0]!;
        }
      ),
      handle(
        op.revokeWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksTokenDelete,
        async (info) => {
          await c.take(info);
          return undefined;
        }
      )
    );
    expect(await listShareLinks(client, WS)).toHaveLength(2);
    await createShareLink(client, WS, { label: "Review", expires_in_days: 7, max_uses: null });
    await revokeShareLink(client, WS, "share-token-open");
    expect(c.seen.map((s) => [s.method, s.path, s.body])).toEqual([
      [
        "POST",
        `/api/v1/teams/workspaces/${WS}/share-links`,
        { label: "Review", expires_in_days: 7, max_uses: null },
      ],
      ["DELETE", `/api/v1/teams/workspaces/${WS}/share-links/share-token-open`, null],
    ]);
  });
});

describe("board reads (tasks 3 to 5)", () => {
  it("reads the summary, limits, AI credits and storage as they come", async () => {
    server.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () => summaryFor([])),
      handle(op.limitsApiV1BillingLimitsWorkspaceIdGet, () => teamLimits),
      handle(op.aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet, () => aiCreditsFor(WS)),
      handle(op.getStorageSummaryApiV1BackupsStorageSummaryGet, () => storageSummary)
    );
    expect((await getWorkspaceSummary(client)).connections_needing_attention.count).toBe(23);
    expect((await getWorkspaceLimits(client, WS)).tier).toBe("team");
    expect((await getAiCredits(client, WS)).total_remaining).toBe(1840);
    expect((await getStorageSummary(client)).over_limit).toBe(false);
  });

  it("throws on a failed summary instead of reading zeros", async () => {
    server.use(
      handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, () =>
        problem(503, { code: "unavailable" })
      )
    );
    await expect(getWorkspaceSummary(client)).rejects.toSatisfy(isApiError);
  });

  it.each([
    [403, "INSUFFICIENT_ROLE"],
    [404, "not_found"],
  ])("lets an AI credit %i propagate (D13)", async (status, code) => {
    server.use(
      handle(op.aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet, () =>
        problem(status, { code })
      )
    );
    const error = await getAiCredits(client, WS).catch((e: unknown) => e);
    expect(isApiError(error) && [error.status, error.code]).toEqual([status, code]);
  });
});

describe("support access (task 7)", () => {
  it("lists and revokes grants", async () => {
    const c = capture();
    server.use(
      handle(op.listSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGet, () => ({
        grants: grantsFor(WS),
      })),
      handle(
        op.revokeSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGrantIdRevokePost,
        async (info) => {
          await c.take(info);
          return {
            ...grantsFor(WS)[0]!,
            status: "revoked" as const,
            revoked_at: "2026-11-23T09:00:00Z",
          };
        }
      )
    );
    expect((await listSupportAccess(client, WS)).map((g) => g.status)).toEqual([
      "active",
      "pending",
      "revoked",
      "denied",
      "expired",
    ]);
    const grant = grantsFor(WS)[0]!;
    expect((await revokeSupportAccess(client, WS, grant.grant_id)).status).toBe("revoked");
    expect(c.seen[0]!.path).toBe(
      `/api/v1/workspaces/${WS}/support-access/${grant.grant_id}/revoke`
    );
  });
});
