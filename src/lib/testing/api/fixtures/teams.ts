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

/** A workspace the signed-in user is not in yet, which the e2e invite tokens join. */
export const invitedWorkspace: WorkspaceSummary = {
  ...workspaceFor("viewer", "e"),
  name: "Invited workspace",
  slug: "invited-workspace",
};

// ---- Phase 2: the workspace's own data (task 12) -------------------------------------------

import type {
  AiCreditBalanceResponse,
  AuditListResponse,
  DomainsSupportRouterGrantResponse,
  LimitsResponse,
  PendingInviteItem,
  ShareLinkResponse,
  StorageSummaryResponse,
  WorkspaceMemberItem,
  WorkspaceSummaryResponse,
} from "#lib/api/generated/types.gen.ts";
import { signedInUser } from "./users.ts";

type AuditEntry = AuditListResponse["entries"][number];
/** `Omit` for each member of a union, so each template is checked against its own action. */
type Template = AuditEntry extends infer E
  ? E extends AuditEntry
    ? Omit<E, "id" | "created_at">
    : never
  : never;

/** The other people in the fixture workspaces. Ada (the signed-in user) is added by role. */
export const people = {
  owen: {
    id: "88888888-8888-4888-8888-888888888881",
    name: "Owen Owner",
    email: "owen@example.com",
  },
  bea: { id: "88888888-8888-4888-8888-888888888882", name: "Bea Admin", email: "bea@example.com" },
  cleo: { id: "88888888-8888-4888-8888-888888888883", name: "Cleo Editor", email: null },
  dan: { id: "88888888-8888-4888-8888-888888888884", name: "Dan Viewer", email: "dan@example.com" },
  /** Wrote audit rows and then left: not in any roster. */
  gone: { id: "88888888-8888-4888-8888-888888888889", name: "Former Member", email: null },
} as const;

const member = (
  who: { id: string; name: string; email: string | null },
  role: WorkspaceRole,
  joined: string,
  avatar: string | null = null
): WorkspaceMemberItem => ({
  user_id: who.id,
  name: who.name,
  email: who.email,
  role,
  joined_at: joined,
  avatar_url: avatar,
});

/**
 * The roster of a workspace where the signed-in user holds `role`: one person in each role, an
 * owner who is someone else when Ada is not, one member with `email: null` (Cleo) and avatars on
 * some rows only.
 */
export function rosterFor(role: WorkspaceRole): WorkspaceMemberItem[] {
  const ada = member(
    { id: signedInUser.id, name: signedInUser.full_name ?? "Ada", email: signedInUser.email },
    role,
    "2026-01-03T10:00:00Z",
    "https://cdn.example.com/avatars/ada.png"
  );
  return [
    ada,
    ...(role === "owner" ? [] : [member(people.owen, "owner", "2026-01-02T08:00:00Z")]),
    member(people.bea, "admin", "2026-01-05T08:00:00Z", "https://cdn.example.com/avatars/bea.png"),
    member(people.cleo, "editor", "2026-01-06T08:00:00Z"),
    member(people.dan, "viewer", "2026-01-07T08:00:00Z"),
  ];
}

/** Invites: pending at viewer, expired at editor, and one pending at admin (an admin's own role). */
export function invitesFor(): PendingInviteItem[] {
  return [
    {
      id: "99999999-9999-4999-8999-999999999991",
      email: "new.viewer@example.com",
      role: "viewer",
      status: "pending",
      created_at: "2026-11-20T09:00:00Z",
      expires_at: "2026-11-27T09:00:00Z",
      invited_by: people.bea.id,
    },
    {
      id: "99999999-9999-4999-8999-999999999992",
      email: "late.editor@example.com",
      role: "editor",
      status: "expired",
      created_at: "2026-10-01T09:00:00Z",
      expires_at: "2026-10-08T09:00:00Z",
      invited_by: people.owen.id,
    },
    {
      id: "99999999-9999-4999-8999-999999999993",
      email: "peer.admin@example.com",
      role: "admin",
      status: "pending",
      created_at: "2026-11-21T09:00:00Z",
      expires_at: "2026-11-28T09:00:00Z",
      invited_by: people.owen.id,
    },
  ];
}

/** Share links: one with an expiry and a use cap, one with neither. */
export function shareLinksFor(workspaceId: string): ShareLinkResponse[] {
  return [
    {
      id: "77777777-7777-4777-8777-777777777771",
      workspace_id: workspaceId,
      label: "Board review",
      token: "share-token-board-review",
      share_url: "https://app.calyphant.test/share/share-token-board-review",
      role: "viewer",
      use_count: 3,
      max_uses: 10,
      expires_at: "2026-12-20T00:00:00Z",
      created_at: "2026-11-01T09:00:00Z",
    },
    {
      id: "77777777-7777-4777-8777-777777777772",
      workspace_id: workspaceId,
      label: "Share link",
      token: "share-token-open",
      share_url: "https://app.calyphant.test/share/share-token-open",
      role: "viewer",
      use_count: 0,
      max_uses: null,
      expires_at: null,
      created_at: "2026-11-10T09:00:00Z",
    },
  ];
}

/** Support grants, one in each status (support.md, "Workspace side"). */
export function grantsFor(workspaceId: string): DomainsSupportRouterGrantResponse[] {
  const grant = (
    n: number,
    status: DomainsSupportRouterGrantResponse["status"],
    extra: Partial<DomainsSupportRouterGrantResponse> = {}
  ): DomainsSupportRouterGrantResponse => ({
    grant_id: `66666666-6666-4666-8666-66666666666${n}`,
    workspace_id: workspaceId,
    ticket: `SUP-10${n}`,
    status,
    approved_at: null,
    expires_at: null,
    revoked_at: null,
    ...extra,
  });
  // The live grants are dated from now: the banner hides a grant whose end has passed, so a
  // fixed date made every test that expects the banner fail once that date went by.
  const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
  return [
    grant(1, "active", { approved_at: hours(-2), expires_at: hours(12) }),
    grant(2, "pending", { expires_at: hours(24) }),
    grant(3, "revoked", {
      approved_at: "2026-11-10T08:00:00Z",
      expires_at: "2026-11-10T20:00:00Z",
      revoked_at: "2026-11-10T09:00:00Z",
    }),
    grant(4, "denied"),
    grant(5, "expired", {
      approved_at: "2026-11-01T08:00:00Z",
      expires_at: "2026-11-01T20:00:00Z",
    }),
  ];
}

/** 23 connections need attention but only 20 come back; one failed backup names no known one. */
export function summaryFor(connectionIds: readonly string[]): WorkspaceSummaryResponse {
  const reasons = ["unreachable", "degraded", "baseline_required"] as const;
  return {
    connections_needing_attention: {
      count: 23,
      items: Array.from({ length: 20 }, (_, i) => ({
        id: `55555555-5555-4555-8555-5555555555${String(i).padStart(2, "0")}`,
        name: `replica-${i + 1}`,
        reason: reasons[i % 3]!,
      })),
    },
    failed_backups: {
      count: 2,
      window_days: 7,
      items: [
        {
          id: "55555555-5555-4555-8555-aaaaaaaaaa01",
          connection_id: connectionIds[0] ?? "",
          created_at: "2026-11-22T03:00:00Z",
        },
        {
          id: "55555555-5555-4555-8555-aaaaaaaaaa02",
          connection_id: "55555555-5555-4555-8555-ffffffffffff",
          created_at: "2026-11-21T03:00:00Z",
        },
      ],
    },
    pending_approvals: {
      count: 1,
      items: [
        {
          id: "55555555-5555-4555-8555-bbbbbbbbbb01",
          connection_id: connectionIds[0] ?? "",
          migration_id: "55555555-5555-4555-8555-cccccccccc01",
          created_at: "2026-11-22T12:00:00Z",
        },
      ],
    },
  };
}

export const teamLimits: LimitsResponse = {
  tier: "team",
  features: ["subdomain", "approvals"],
  limits: {
    ai_requests_per_day: 500,
    backup_retention_days: 30,
    backups: 100,
    can_emergency_force_rewind: false,
    can_require_approvals: true,
    can_rewind: true,
    can_run_shadow_restore: true,
    can_run_simulation_dry_run: "reversible_only",
    can_keep_alive: true,
    can_schedule_backups: true,
    connections: 10,
    contact_sales: false,
    export_max_rows: 100000,
    handpick_max_tables: 50,
    max_backup_storage_bytes: 50 * 1024 ** 3,
    max_concurrent_backup_jobs: 2,
    max_concurrent_imports: 2,
    max_concurrent_restore_jobs: 1,
    max_import_rows_per_job: 1000000,
    max_monthly_egress_bytes: 100 * 1024 ** 3,
    min_backup_interval_seconds: 3600,
    pre_restore_local_only_forced: false,
    pre_restore_retention_days_max: 14,
    query_timeout_seconds: 60,
    restore_reconcile_max_severity: "lossy",
    rewind_max_hops: 5,
    rewind_reversibility_min: "reversible",
    saved_queries: 200,
    streaming_rows: 100000,
    workspace_members: 5,
  },
};

export const aiCreditsFor = (workspaceId: string): AiCreditBalanceResponse => ({
  workspace_id: workspaceId,
  total_remaining: 1840,
  monthly_remaining: 1500,
  rollover_remaining: 240,
  paid_refill_remaining: 100,
  manual_adjustment_remaining: 0,
});

export const storageSummary: StorageSummaryResponse = {
  calyphant: {
    backup_count: 14,
    total_bytes: 12 * 1024 ** 3,
    oldest: "2026-10-01T03:00:00Z",
    newest: "2026-11-22T03:00:00Z",
  },
  external: { backup_count: 0, total_bytes: 0, oldest: null, newest: null },
  over_limit: false,
  storage_limit_bytes: 50 * 1024 ** 3,
};

/**
 * 230 audit rows, newest first, cycling one template per action family, with a
 * `legacy_unclassified` row, a `null` actor (the system), an actor who left, and `support.*`
 * rows (whose `resource_type` is `connection` or `support_access_grant`).
 */
export function auditFor(workspaceId: string, connectionId: string): AuditEntry[] {
  const base = { workspace_id: workspaceId, ip_address: "203.0.113.7" };
  const templates: Template[] = [
    {
      ...base,
      action: "connection.create",
      actor_id: people.bea.id,
      resource_type: "connection",
      resource_id: connectionId,
      diff: {},
      meta: { name: "Production" },
    },
    {
      ...base,
      action: "migration.applied",
      actor_id: signedInUser.id,
      resource_type: "migration",
      resource_id: "55555555-5555-4555-8555-cccccccccc01",
      diff: {},
      meta: {
        checksum: null,
        connection_id: connectionId,
        force_apply: false,
        generated_by: "diff",
        label: "add_orders_index",
        version: "20261120",
      },
    },
    {
      ...base,
      action: "backup.create",
      actor_id: null,
      resource_type: "backup",
      resource_id: "55555555-5555-4555-8555-aaaaaaaaaa01",
      diff: {},
      meta: { connection_id: connectionId, format: "calyph", schema_only: false },
    },
    {
      ...base,
      action: "query.execute",
      actor_id: people.cleo.id,
      resource_type: "connection",
      resource_id: connectionId,
      diff: {},
      meta: {
        auth_method: "access_token",
        risk_level: "normal",
        sql_preview: "update orders set status = 'shipped' where id = $1",
        sql_sha256: "ab".repeat(32),
        statement_class: "write",
        attempt_id: "77777777-7777-4777-8777-777777777701",
      },
    },
    {
      ...base,
      action: "query.outcome",
      actor_id: people.cleo.id,
      resource_type: "connection",
      resource_id: connectionId,
      diff: {},
      meta: {
        attempt_id: "77777777-7777-4777-8777-777777777701",
        outcome: "ok",
        error_code: null,
        statement_classes: ["write"],
        migration_id: null,
        migration_status: null,
      },
    },
    {
      ...base,
      action: "table_row.update",
      actor_id: people.gone.id,
      resource_type: "table_row",
      resource_id: "42",
      diff: { before: { status: "new" }, after: { status: "paid" } },
      meta: {
        connection_id: connectionId,
        pk_column: "id",
        schema: "public",
        snapshot_format: 1,
        table: "orders",
      },
    },
    {
      ...base,
      action: "support.action",
      actor_id: null,
      resource_type: "connection",
      resource_id: connectionId,
      diff: {},
      meta: {
        action: "schema.refresh",
        actor: "Calyphant support",
        changed: true,
        count: 1,
        grant_id: "66666666-6666-4666-8666-666666666661",
        ticket: "SUP-101",
      },
    },
    {
      ...base,
      action: "support.access_granted",
      actor_id: null,
      resource_type: "support_access_grant",
      resource_id: "66666666-6666-4666-8666-666666666661",
      diff: {},
      meta: { actor: "Calyphant support", expires_at: "2026-11-23T20:00:00Z", ticket: "SUP-101" },
    },
    {
      ...base,
      action: "admin.workspace_subdomain_update",
      actor_id: null,
      resource_type: "workspace",
      resource_id: workspaceId,
      diff: { before: null, after: "acme" },
      meta: { reason: "Requested by the owner" },
    },
    {
      ...base,
      action: "recovery.case_opened",
      actor_id: null,
      resource_type: "account_recovery_case",
      resource_id: "55555555-5555-4555-8555-dddddddddd01",
      diff: {},
      meta: { actor: "Calyphant support", target_user_id: people.dan.id, ticket: "REC-7" },
    },
    {
      ...base,
      action: "legacy_unclassified",
      actor_id: people.owen.id,
      resource_type: "workspace",
      resource_id: workspaceId,
      recorded_action: "workspace.renamed",
      diff: { name: ["Old", "New"] },
      meta: { source: "v1" },
    },
  ];
  const start = Date.parse("2026-11-23T12:00:00Z");
  return Array.from({ length: 230 }, (_, i) => ({
    ...templates[i % templates.length]!,
    id: `12345678-0000-4000-8000-${String(i).padStart(12, "0")}`,
    created_at: new Date(start - i * 37 * 60_000).toISOString(),
  })) as AuditEntry[];
}
