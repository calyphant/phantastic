import { HttpResponse, type HttpHandler } from "msw";
import type { ConnectionResponse, WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { handle, op, problem, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import {
  aiCreditsFor,
  auditFor,
  invitedWorkspace,
  storageSummary,
  summaryFor,
  teamLimits,
} from "#lib/testing/api/fixtures/teams.ts";
import { dataOf, state } from "./state.ts";
import { exportCapOf } from "./table-handlers.ts";

// The Phase 2 workspace routes (task 12): roster, invites, share links, settings, audit, support
// access, API keys and the board's reads, over the fixtures in `src/lib/testing/api/fixtures`.
// Each answer follows the domain doc's status and `detail` (teams.md has no codes for most).

export interface Helpers {
  token(sub: string, workspaceId?: string | null): string;
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
  detailProblem(status: number, detail: unknown, retryAfter?: number): Response;
  connections: () => readonly ConnectionResponse[];
}

/** Who calls a workspace route: a member with a role, or a share-link guest. */
type Caller =
  | { kind: "member"; sub: string; workspaceId: string; role: WorkspaceRole }
  | { kind: "guest"; workspaceId: string };

const GUEST = "guest:";
const json = (status: number, body: unknown) => HttpResponse.json(body as never, { status });

export function workspaceHandlers(h: Helpers): HttpHandler[] {
  /** The caller of a workspace-scoped route, or the response that refuses them. */
  function caller(info: ResolverInfo, pathWorkspace?: string): Caller | Response {
    const claims = h.claimsOf(info.request);
    const workspaceId = claims?.workspace_id;
    if (!claims?.sub || !workspaceId) return h.unauthorized();
    if (pathWorkspace && pathWorkspace !== workspaceId) {
      return problem(403, {
        code: "WORKSPACE_SCOPE_MISMATCH",
        error: "Token is not scoped to this workspace.",
        detail: {
          code: "WORKSPACE_SCOPE_MISMATCH",
          message: "Token is not scoped to this workspace.",
        },
        request_id: "mock",
      });
    }
    if (claims.sub.startsWith(GUEST)) {
      const linkToken = claims.sub.slice(GUEST.length);
      const alive = dataOf(workspaceId).shareLinks.some((l) => l.token === linkToken);
      return alive ? { kind: "guest", workspaceId } : h.unauthorized();
    }
    const role = dataOf(workspaceId).members.find((m) => m.user_id === claims.sub)?.role;
    if (!role || !state.workspaces.has(workspaceId)) {
      return h.detailProblem(404, "Workspace not found.");
    }
    return { kind: "member", sub: claims.sub, workspaceId, role };
  }

  /** The documented role refusal (teams.md, "Coded 403s"). */
  const refuse = (current: WorkspaceRole | null, required: WorkspaceRole) =>
    json(403, {
      code: "INSUFFICIENT_ROLE",
      error: `Requires ${required} role.`,
      detail: {
        code: "INSUFFICIENT_ROLE",
        message: `Requires ${required} role.`,
        current_role: current,
        required_role: required,
        allowed_roles: (Object.keys(ROLE_RANK) as WorkspaceRole[]).filter(
          (r) => ROLE_RANK[r] >= ROLE_RANK[required]
        ),
      },
    });

  const guestRefused = () =>
    problem(403, {
      code: "SHARE_GUEST_FORBIDDEN",
      error: "Share-link guests have viewer-only workspace access.",
    });

  /** A member at `min` or above; a guest only when `guest` allows reads. */
  function need(
    info: ResolverInfo,
    min: WorkspaceRole,
    options: { guest?: boolean; path?: boolean } = {}
  ): Extract<Caller, { kind: "member" }> | Extract<Caller, { kind: "guest" }> | Response {
    const pathWs = options.path === false ? undefined : String(info.params.workspace_id ?? "");
    const who = caller(info, pathWs || undefined);
    if (who instanceof Response) return who;
    if (who.kind === "guest") return options.guest ? who : guestRefused();
    if (ROLE_RANK[who.role] < ROLE_RANK[min]) return refuse(who.role, min);
    return who;
  }

  const member = (info: ResolverInfo, min: WorkspaceRole, path = true) => {
    const who = need(info, min, { path });
    return who instanceof Response || who.kind === "member" ? who : guestRefused();
  };

  const below = (actor: WorkspaceRole, target: WorkspaceRole) =>
    ROLE_RANK[target] < ROLE_RANK[actor];

  const body = async <T>(info: ResolverInfo) => (await info.request.json()) as T;

  return [
    // ── Workspace settings ────────────────────────────────────────────────────────────────
    handle(op.renameWorkspaceApiV1TeamsWorkspacesWorkspaceIdPatch, async (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      const { name } = await body<{ name: string }>(info);
      const ws = state.workspaces.get(who.workspaceId)!;
      const changed = ws.name !== name.trim();
      ws.name = name.trim();
      return { id: ws.id, name: ws.name, slug: ws.slug, subdomain: ws.subdomain, changed };
    }),

    handle(op.deleteWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdDelete, (info) => {
      const who = member(info, "owner");
      if (who instanceof Response) return who;
      state.workspaces.delete(who.workspaceId);
      for (const set of state.memberOf.values()) set.delete(who.workspaceId);
      return undefined;
    }),

    handle(op.resolveWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdResolveGet, (info) => {
      const who = need(info, "viewer", { guest: true });
      if (who instanceof Response) return who;
      const subdomain = dataOf(who.workspaceId).subdomain;
      return {
        workspace_id: who.workspaceId,
        subdomain,
        redirect_url: subdomain ? `https://${subdomain}.calyphant.test` : null,
      };
    }),

    handle(
      op.updateWorkspaceSubdomainApiV1TeamsWorkspacesWorkspaceIdSubdomainPatch,
      async (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        if (data.subdomain) {
          return problem(403, {
            code: "SUBDOMAIN_LOCKED",
            error: "This workspace already has a subdomain.",
          });
        }
        const { subdomain } = await body<{ subdomain: string | null }>(info);
        // Test controls: `lowtier` stands for a workspace below Team, `taken` for a taken label.
        if (subdomain === "lowtier") {
          return problem(403, {
            code: "ENTITLEMENT_EXCEEDED",
            error: "Subdomains are available on Team tier and above.",
          });
        }
        if (subdomain === "taken") return h.detailProblem(409, "Subdomain unavailable: taken");
        data.subdomain = subdomain ?? state.workspaces.get(who.workspaceId)!.slug.slice(0, 20);
        return { subdomain: data.subdomain, updated: true };
      }
    ),

    handle(
      op.getWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyGet,
      (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        return {
          workspace_id: who.workspaceId,
          ...data.policy,
          ca_bundle_fingerprint: data.caFingerprint,
        };
      }
    ),

    handle(
      op.updateWorkspaceSecurityPolicyApiV1TeamsWorkspacesWorkspaceIdSecurityPolicyPatch,
      async (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        const patch = await body<Partial<Record<keyof typeof data.policy, boolean | null>>>(info);
        const changed: string[] = [];
        for (const key of Object.keys(data.policy) as (keyof typeof data.policy)[]) {
          const next = patch[key];
          if (typeof next === "boolean" && next !== data.policy[key]) {
            data.policy[key] = next;
            changed.push(key);
          }
        }
        return {
          workspace_id: who.workspaceId,
          ...data.policy,
          ca_bundle_fingerprint: data.caFingerprint,
          changed_fields: changed,
        };
      }
    ),

    handle(op.getWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaGet, (info) => {
      const who = need(info, "viewer", { guest: true });
      if (who instanceof Response) return who;
      return {
        workspace_id: who.workspaceId,
        default_schema: dataOf(who.workspaceId).defaultSchema,
      };
    }),

    handle(
      op.updateWorkspaceDefaultSchemaApiV1TeamsWorkspacesWorkspaceIdDefaultSchemaPatch,
      async (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        const { default_schema } = await body<{ default_schema: string | null }>(info);
        dataOf(who.workspaceId).defaultSchema = default_schema ?? null;
        return { workspace_id: who.workspaceId, default_schema: default_schema ?? null };
      }
    ),

    handle(
      op.uploadWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundlePost,
      async (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        const { pem } = await body<{ pem: string }>(info);
        if (pem.length > 32 * 1024) return new Response(null, { status: 413 });
        if (!pem.includes("BEGIN CERTIFICATE") || pem.includes("INVALID")) {
          return problem(422, {
            code: "CA_BUNDLE_INVALID_PEM",
            error: "The bundle does not parse as X.509.",
          });
        }
        const data = dataOf(who.workspaceId);
        data.caFingerprint = `sha256:${pem.length.toString(16).padStart(8, "0")}ab12cd34`;
        return { workspace_id: who.workspaceId, ca_bundle_fingerprint: data.caFingerprint };
      }
    ),

    handle(
      op.removeWorkspaceCaBundleEndpointApiV1TeamsWorkspacesWorkspaceIdCaBundleDelete,
      (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        dataOf(who.workspaceId).caFingerprint = null;
        return { workspace_id: who.workspaceId, ca_bundle_fingerprint: null };
      }
    ),

    // ── Members ───────────────────────────────────────────────────────────────────────────
    handle(op.listWorkspaceMembersApiV1TeamsWorkspacesWorkspaceIdMembersGet, (info) => {
      const who = need(info, "viewer", { guest: true });
      if (who instanceof Response) return who;
      const admin = who.kind === "member" && ROLE_RANK[who.role] >= ROLE_RANK.admin;
      // Email is visible to owners and admins only (teams.md).
      return {
        members: dataOf(who.workspaceId).members.map((m) => (admin ? m : { ...m, email: null })),
      };
    }),

    handle(
      op.updateMemberRoleApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdPatch,
      async (info) => {
        const who = member(info, "admin");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        const target = data.members.find((m) => m.user_id === info.params.target_user_id);
        if (!target) return h.detailProblem(404, "Member not found.");
        const { role } = await body<{ role: WorkspaceRole }>(info);
        if (!below(who.role, target.role)) {
          return h.detailProblem(403, "Cannot manage a member with equal or higher role.");
        }
        if (!below(who.role, role)) {
          return h.detailProblem(403, "Cannot assign a role equal to or higher than your own.");
        }
        target.role = role;
        return { updated: true };
      }
    ),

    handle(
      op.removeWorkspaceMemberApiV1TeamsWorkspacesWorkspaceIdMembersTargetUserIdDelete,
      (info) => {
        const who = member(info, "admin");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        const target = data.members.find((m) => m.user_id === info.params.target_user_id);
        if (!target) return h.detailProblem(404, "Member not found.");
        if (!below(who.role, target.role)) {
          return h.detailProblem(403, "Cannot remove a member with equal or higher role.");
        }
        data.members = data.members.filter((m) => m !== target);
        state.memberOf.get(target.user_id)?.delete(who.workspaceId);
        return undefined;
      }
    ),

    handle(
      op.transferWorkspaceOwnerApiV1TeamsWorkspacesWorkspaceIdTransferOwnershipPost,
      async (info) => {
        const who = member(info, "owner");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        const { target_user_id } = await body<{ target_user_id: string }>(info);
        const target = data.members.find((m) => m.user_id === target_user_id);
        if (!target || target.user_id === who.sub) {
          return h.detailProblem(400, "Target user must already be a workspace member.");
        }
        target.role = "owner";
        data.members.find((m) => m.user_id === who.sub)!.role = "admin";
        return { workspace_id: who.workspaceId, new_owner: target_user_id, transferred: true };
      }
    ),

    handle(op.leaveWorkspaceEndpointApiV1TeamsWorkspacesWorkspaceIdLeaveDelete, (info) => {
      const who = member(info, "viewer");
      if (who instanceof Response) return who;
      const data = dataOf(who.workspaceId);
      const owners = data.members.filter((m) => m.role === "owner");
      if (who.role === "owner" && owners.length === 1) {
        return h.detailProblem(
          400,
          "You are the only owner of this workspace and cannot leave. Transfer ownership to another member first, or delete the workspace."
        );
      }
      data.members = data.members.filter((m) => m.user_id !== who.sub);
      state.memberOf.get(who.sub)?.delete(who.workspaceId);
      return undefined;
    }),

    // ── Invites ───────────────────────────────────────────────────────────────────────────
    handle(op.inviteMemberApiV1TeamsWorkspacesWorkspaceIdInvitePost, async (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      const { email, role = "viewer" } = await body<{ email: string; role?: WorkspaceRole }>(info);
      if (!below(who.role, role)) {
        return h.detailProblem(
          403,
          "You cannot invite someone with a role equal to or higher than yours."
        );
      }
      // Test controls by the address's local part.
      if (email.startsWith("limit@")) {
        return problem(403, {
          code: "ENTITLEMENT_EXCEEDED",
          error: "Workspace member limit reached (5/5).",
        });
      }
      if (email.startsWith("ratelimited@")) {
        return h.detailProblem(
          429,
          "Workspace invites are temporarily unavailable. Please try again shortly.",
          30
        );
      }
      const data = dataOf(who.workspaceId);
      const token = `invite-${crypto.randomUUID()}`;
      const expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
      data.invites.unshift({
        id: crypto.randomUUID(),
        email,
        role,
        status: "pending",
        created_at: new Date().toISOString(),
        expires_at,
        invited_by: who.sub,
        token,
      });
      return json(201, { email, expires_at, token });
    }),

    handle(op.listWorkspaceInvitesApiV1TeamsWorkspacesWorkspaceIdInvitesGet, (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      return { invites: dataOf(who.workspaceId).invites.map(({ token: _, ...rest }) => rest) };
    }),

    handle(
      op.resendWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdResendPost,
      (info) => {
        const who = member(info, "admin");
        if (who instanceof Response) return who;
        const invite = dataOf(who.workspaceId).invites.find((i) => i.id === info.params.invite_id);
        if (!invite) return h.detailProblem(404, "Invite not found.");
        if (invite.email.startsWith("late.")) {
          return h.detailProblem(
            429,
            "Workspace invites are temporarily unavailable. Please try again shortly.",
            30
          );
        }
        invite.status = "pending";
        invite.expires_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
        return { id: invite.id, email: invite.email, expires_at: invite.expires_at };
      }
    ),

    handle(op.revokeWorkspaceInviteApiV1TeamsWorkspacesWorkspaceIdInvitesInviteIdDelete, (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      const data = dataOf(who.workspaceId);
      const before = data.invites.length;
      data.invites = data.invites.filter((i) => i.id !== info.params.invite_id);
      return data.invites.length === before ? h.detailProblem(404, "Invite not found.") : undefined;
    }),

    handle(op.acceptWorkspaceInviteApiV1TeamsInvitesTokenAcceptPost, (info) => {
      const claims = h.claimsOf(info.request);
      if (!claims?.sub) return h.unauthorized();
      if (claims.workspace_id) {
        return problem(403, {
          code: "ACCOUNT_TOKEN_REQUIRED",
          error: "Interactive account access token required for invite acceptance.",
        });
      }
      const token = String(info.params.token);
      // Test controls: tokens that answer each documented 400.
      const answers: Record<string, string> = {
        "expired-invite": "Invite has expired.",
        "wrong-email-invite": "This invite was sent to a different email address.",
        "full-invite": "Workspace member limit reached (5/5).",
      };
      if (answers[token]) return h.detailProblem(400, answers[token]);
      if (token !== "join-invited") {
        return h.detailProblem(400, "Invite not found or already accepted.");
      }
      const mine = state.memberOf.get(claims.sub) ?? new Set<string>();
      if (mine.has(invitedWorkspace.id)) {
        return h.detailProblem(400, "You are already a member of this workspace.");
      }
      mine.add(invitedWorkspace.id);
      state.memberOf.set(claims.sub, mine);
      const data = dataOf(invitedWorkspace.id);
      const user = state.users.get(claims.sub);
      data.members.push({
        user_id: claims.sub,
        name: user?.full_name ?? null,
        email: user?.email ?? null,
        role: "viewer",
        joined_at: new Date().toISOString(),
        avatar_url: null,
      });
      return { workspace_id: invitedWorkspace.id, role: "viewer" as const };
    }),

    // ── Share links ───────────────────────────────────────────────────────────────────────
    handle(op.listWorkspaceShareLinksApiV1TeamsWorkspacesWorkspaceIdShareLinksGet, (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      return { share_links: dataOf(who.workspaceId).shareLinks };
    }),

    handle(
      op.createWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksPost,
      async (info) => {
        const who = member(info, "admin");
        if (who instanceof Response) return who;
        const req = await body<{
          label?: string;
          expires_in_days?: number | null;
          max_uses?: number | null;
        }>(info);
        const token = `share-${crypto.randomUUID()}`;
        const link = {
          id: crypto.randomUUID(),
          workspace_id: who.workspaceId,
          label: req.label ?? "Share link",
          token,
          share_url: `https://app.calyphant.test/share/${token}`,
          role: "viewer" as const,
          use_count: 0,
          max_uses: req.max_uses ?? null,
          expires_at: req.expires_in_days
            ? new Date(Date.now() + req.expires_in_days * 86_400_000).toISOString()
            : null,
          created_at: new Date().toISOString(),
        };
        dataOf(who.workspaceId).shareLinks.unshift(link);
        return json(201, link);
      }
    ),

    handle(
      op.revokeWorkspaceShareLinkApiV1TeamsWorkspacesWorkspaceIdShareLinksTokenDelete,
      (info) => {
        const who = member(info, "admin");
        if (who instanceof Response) return who;
        const data = dataOf(who.workspaceId);
        const before = data.shareLinks.length;
        data.shareLinks = data.shareLinks.filter((l) => l.token !== info.params.token);
        if (data.shareLinks.length === before) return h.detailProblem(404, "Share link not found.");
        return undefined;
      }
    ),

    handle(op.redeemPublicShareLinkApiV1TeamsShareLinksTokenRedeemPost, (info) => {
      const token = String(info.params.token);
      const key = info.request.headers.get("idempotency-key") ?? "";
      const replay = state.redemptions.get(`${token}:${key}`);
      if (replay) {
        return { ...replay, redemption: { ...replay.redemption, idempotent_replay: true } };
      }
      for (const workspaceId of state.workspaces.keys()) {
        const data = dataOf(workspaceId);
        const link = data.shareLinks.find((l) => l.token === token);
        if (!link) continue;
        const spent = link.max_uses !== null && link.max_uses !== undefined;
        if (
          (spent && link.use_count >= link.max_uses!) ||
          (link.expires_at && Date.parse(link.expires_at) < Date.now())
        ) {
          break;
        }
        link.use_count += 1;
        // The whole `ShareLinkRedemptionResponse`: the link as it now stands, the guest token
        // and the redemption record.
        const answer = {
          ...link,
          guest_session_token: h.token(`${GUEST}${token}`, workspaceId),
          token_type: "bearer" as const,
          redemption: {
            id: crypto.randomUUID(),
            redeemed_at: new Date().toISOString(),
            expires_at: link.expires_at ?? null,
            idempotency_key: key || null,
            idempotent_replay: false,
            resumed_session: false,
          },
        };
        state.redemptions.set(`${token}:${key}`, answer);
        return answer;
      }
      return h.detailProblem(404, "Share link not found or exhausted.");
    }),

    // ── Board reads ───────────────────────────────────────────────────────────────────────
    handle(op.listConnectionsApiV1ConnectionsGet, (info) => {
      const who = need(info, "viewer", { guest: true, path: false });
      if (who instanceof Response) return who;
      // The replica reports a weaker TLS mode, so the security page has one to list (D12).
      const items = h
        .connections()
        .filter((c) => c.workspace_id === who.workspaceId)
        .map((c) =>
          c.name === "Replica" && c.capabilities
            ? {
                ...c,
                capabilities: {
                  ...c.capabilities,
                  ssl_advisory: {
                    code: "SSL_REQUIRE_NO_CA_VERIFY" as const,
                    message: "The connection encrypts but does not verify the server.",
                    recommended_action: "Use verify-full.",
                    severity: "warning" as const,
                    sslmode: "require" as const,
                  },
                },
              }
            : c
        );
      // Newest first, a page at a time, as the backend pages it (D13).
      const q = new URL(info.request.url).searchParams;
      const limit = Number(q.get("limit") ?? 50);
      const offset = Number(q.get("offset") ?? 0);
      const ordered = [...items].reverse();
      return {
        items: ordered.slice(offset, offset + limit),
        total: ordered.length,
        limit,
        offset,
      } as never;
    }),

    handle(op.getWorkspaceSummaryApiV1ConnectionsSummaryGet, (info) => {
      const who = need(info, "viewer", { path: false });
      if (who instanceof Response) return who;
      if (who.kind === "guest") return guestRefused();
      return summaryFor(
        h
          .connections()
          .filter((c) => c.workspace_id === who.workspaceId)
          .map((c) => c.id)
      );
    }),

    handle(op.limitsApiV1BillingLimitsWorkspaceIdGet, (info) => {
      const who = member(info, "viewer");
      if (who instanceof Response) return who;
      return {
        ...teamLimits,
        limits: {
          ...teamLimits.limits,
          can_keep_alive: state.canKeepAlive,
          export_max_rows: exportCapOf(teamLimits.limits.export_max_rows),
        },
      };
    }),

    handle(op.aiCreditsApiV1BillingWorkspaceWorkspaceIdAiCreditsGet, (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      return aiCreditsFor(who.workspaceId);
    }),

    handle(op.getStorageSummaryApiV1BackupsStorageSummaryGet, (info) => {
      const who = member(info, "admin", false);
      if (who instanceof Response) return who;
      return storageSummary;
    }),

    // ── Audit and support access ──────────────────────────────────────────────────────────
    handle(op.listWorkspaceAuditApiV1AuditGet, (info) => {
      const who = member(info, "admin", false);
      if (who instanceof Response) return who;
      const q = new URL(info.request.url).searchParams;
      const connection = h.connections().find((c) => c.workspace_id === who.workspaceId);
      let rows = auditFor(who.workspaceId, connection?.id ?? who.workspaceId);
      const action = q.get("action");
      const resource = q.get("resource_type");
      const actor = q.get("actor_id");
      const since = q.get("since");
      if (action) rows = rows.filter((r) => r.action === action);
      if (resource) rows = rows.filter((r) => r.resource_type === resource);
      if (actor) rows = rows.filter((r) => r.actor_id === actor);
      if (since) rows = rows.filter((r) => r.created_at >= since);
      const limit = Number(q.get("limit") ?? 100);
      const offset = Number(q.get("offset") ?? 0);
      return { entries: rows.slice(offset, offset + limit), limit, offset };
    }),

    handle(op.listSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGet, (info) => {
      const who = member(info, "admin");
      if (who instanceof Response) return who;
      return { grants: dataOf(who.workspaceId).grants };
    }),

    handle(
      op.revokeSupportAccessApiV1WorkspacesWorkspaceIdSupportAccessGrantIdRevokePost,
      (info) => {
        const who = member(info, "admin");
        if (who instanceof Response) return who;
        const grant = dataOf(who.workspaceId).grants.find(
          (g) => g.grant_id === info.params.grant_id
        );
        if (!grant || (grant.status !== "active" && grant.status !== "pending")) {
          return problem(404, { code: "GRANT_NOT_FOUND", error: "Grant not found." });
        }
        grant.status = "revoked";
        grant.revoked_at = new Date().toISOString();
        return grant;
      }
    ),

    // ── API keys on a workspace token (users.md: the list is then workspace-scoped) ─────────
    handle(op.createUserApiKeyApiV1UsersMeApiKeysPost, async (info) => {
      const who = member(info, "viewer", false);
      if (who instanceof Response) return who;
      const req = await body<{
        name: string;
        scope?: "read" | "write" | "admin";
        expires_at?: string | null;
        workspace_id?: string | null;
      }>(info);
      if (req.workspace_id && req.workspace_id !== who.workspaceId) {
        return problem(403, {
          code: "WORKSPACE_SCOPE_MISMATCH",
          error: "Token is not scoped to this workspace.",
          detail: {
            code: "WORKSPACE_SCOPE_MISMATCH",
            message: "Token is not scoped to this workspace.",
          },
          request_id: "mock",
        });
      }
      const id = crypto.randomUUID();
      const key = `caly_${id.replace(/-/g, "")}`;
      const scope = req.scope ?? "read";
      const keys = state.apiKeys.get(who.sub) ?? [];
      keys.unshift({
        id,
        name: req.name,
        preview: `${key.slice(0, 9)}…${key.slice(-4)}`,
        scope,
        workspace_id: who.workspaceId,
        created_at: new Date().toISOString(),
        expires_at: req.expires_at ?? null,
        last_used_at: null,
      });
      state.apiKeys.set(who.sub, keys);
      return json(201, {
        id,
        key,
        name: req.name,
        preview: keys[0]!.preview,
        scope,
        workspace_id: who.workspaceId,
        warning: "Store this key now. It will not be shown again.",
      });
    }),
  ];
}
