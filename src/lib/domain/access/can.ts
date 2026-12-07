import type {
  ConnectionAccess as WireAccess,
  ConnectionLifecycleState,
  ConnectionResponse,
  WorkspaceRole,
} from "#lib/api/index.ts";
import { m } from "#paraglide/messages.js";
import { ACTIONS, ROLE_RANK, type Action, type ActionRule, type PlanLimitKey } from "./actions.ts";

// The one question every control asks (foundations.md, F2). Hiding is presentation only; the
// backend still refuses what this allows by mistake (C7). What it cannot confirm, it refuses.

type BlockerCode =
  | "guest"
  | "role_required"
  | "role_unknown"
  | "impersonation_read_only"
  | "read_only_connection"
  | "access_unverified"
  | "connection_unknown"
  | "baseline_required"
  | "plan_limit"
  // A schema change waits for the schema's epoch, so none is built on an old copy (C44).
  | "schema_state_unknown";

/** A structured reason (A8): the code to branch on, a label to show, and more when it helps. */
export interface Blocker {
  code: BlockerCode;
  label: string;
  message?: string;
}

/**
 * `hidden` when the viewer can never do it in this workspace (a guest, a role too low); `disabled`
 * with the blocker's label when the reason can pass (a read-only role, the baseline, a plan limit).
 */
export type Access =
  { allowed: true } | { allowed: false; blocker: Blocker; presentation: "hidden" | "disabled" };

/**
 * What a connection says about writing (connections.md, "capabilities.access"). `undefined` means
 * the console holds no connection state at all, which is not writable either.
 */
export interface ConnectionAccess {
  /** `can_write`: `unknown` is a check that did not complete, refused as unverified, not as read-only. */
  write: WireAccess["can_write"] | undefined;
  /** Why `write` is not `yes`, to choose the message. */
  reason: WireAccess["reason"];
  /** `CREATE` on the default schema, which schema changes also need. `null` was not checked. */
  ddl: boolean | null;
  lifecycle: ConnectionLifecycleState | undefined;
}

export interface AccessContext {
  /** The workspace role as the API sent it. Anything outside `WorkspaceRole` fails closed. */
  role: string | null | undefined;
  /** A share-link guest session: reads only. */
  guest?: boolean;
  /** A staff member viewing as this user: the token is read-only (admin.md, impersonation). */
  impersonating?: boolean;
  /** The connection the control acts on, when it acts on one. */
  connection?: ConnectionAccess | null;
  /** Plan limits the caller has seen reached (count against `PlanLimits`). */
  limitsReached?: ReadonlySet<PlanLimitKey>;
}

/**
 * A connection's write state. `access` is the one answer every write path reads. A connection
 * stored before it existed has `access: null` and reads from `privileges`, which has no schema
 * check, so its DDL is unverified; one with neither is `unknown`, so no stored shape lets a write
 * through (connections.md).
 */
export function connectionAccess(connection: {
  capabilities?: ConnectionResponse["capabilities"] | null;
  lifecycle_state?: ConnectionLifecycleState;
}): ConnectionAccess {
  const lifecycle = connection.lifecycle_state;
  const access = connection.capabilities?.access;
  if (access) {
    return { write: access.can_write, reason: access.reason, ddl: access.can_ddl, lifecycle };
  }
  const privileges = connection.capabilities?.privileges;
  if (privileges) {
    return { write: privileges.is_read_only ? "no" : "yes", reason: null, ddl: null, lifecycle };
  }
  return { write: "unknown", reason: "UNVERIFIED", ddl: null, lifecycle };
}

const READ_ONLY_MESSAGES = {
  REPLICA: m.access_read_only_replica,
  SESSION_DEFAULT: m.access_read_only_session_default,
  NO_WRITE_PRIVILEGES: m.access_read_only_connection_message,
  UNVERIFIED: m.access_unverified_message,
} satisfies Record<NonNullable<WireAccess["reason"]>, () => string>;

/** Why the connection cannot write, in the person's terms. */
export function readOnlyMessage(reason: WireAccess["reason"]): string {
  return (reason ? READ_ONLY_MESSAGES[reason] : m.access_read_only_connection_message)();
}

const unverified = (): Access =>
  disabled({
    code: "access_unverified",
    label: m.access_unverified(),
    message: m.access_unverified_message(),
  });

const ALLOWED: Access = { allowed: true };

const hidden = (blocker: Blocker): Access => ({ allowed: false, blocker, presentation: "hidden" });
const disabled = (blocker: Blocker): Access => ({
  allowed: false,
  blocker,
  presentation: "disabled",
});

const isRole = (role: unknown): role is WorkspaceRole =>
  typeof role === "string" && Object.hasOwn(ROLE_RANK, role);

/** A role's name as the person reads it. */
export const roleName = (role: WorkspaceRole): string => ROLE_NAMES[role]();

const ROLE_NAMES = {
  owner: m.role_owner,
  admin: m.role_admin,
  editor: m.role_editor,
  viewer: m.role_viewer,
} satisfies Record<WorkspaceRole, () => string>;

export function can(action: Action, ctx: AccessContext): Access {
  const rule: ActionRule = ACTIONS[action];

  if (ctx.guest) {
    // A guest holds no role at all; the backend refuses guests every write.
    return rule.guest ? ALLOWED : hidden({ code: "guest", label: m.access_guest() });
  }

  if (rule.write && ctx.impersonating) {
    return disabled({ code: "impersonation_read_only", label: m.access_impersonation() });
  }

  // The person's own account has no workspace role to rank.
  if (rule.account) return ALLOWED;

  if (!isRole(ctx.role)) {
    // A role the console does not know may be newer than this build or may be missing. Viewer
    // reads stay open (every member has them); anything more waits for a role it can rank.
    if (!rule.write && rule.min === "viewer") return ALLOWED;
    return disabled({
      code: "role_unknown",
      label: m.access_role_unknown(),
      message: m.access_role_unknown_message(),
    });
  }

  if (ROLE_RANK[ctx.role] < ROLE_RANK[rule.min]) {
    return hidden({
      code: "role_required",
      label: m.access_role_required({ role: roleName(rule.min) }),
    });
  }

  if (rule.writableConnection || rule.verifiedAccess || rule.baseline) {
    const connection = ctx.connection;
    const unknown =
      !connection ||
      ((rule.writableConnection || rule.verifiedAccess) && connection.write === undefined) ||
      (rule.baseline && connection.lifecycle === undefined);
    if (unknown) {
      return disabled({ code: "connection_unknown", label: m.access_connection_unknown() });
    }
    if ((rule.writableConnection || rule.verifiedAccess) && connection.write === "unknown") {
      return unverified();
    }
    // Anything but "yes" refuses, so a state a newer server adds is not read as writable.
    if (rule.writableConnection && connection.write !== "yes") {
      return disabled({
        code: "read_only_connection",
        label: m.access_read_only_connection(),
        message: readOnlyMessage(connection.reason),
      });
    }
    if (rule.writableConnection && rule.ddl && connection.ddl !== true) {
      if (connection.ddl === null) return unverified();
      return disabled({
        code: "read_only_connection",
        label: m.access_read_only_connection(),
        message: m.access_no_ddl_message(),
      });
    }
    if (rule.baseline && connection.lifecycle === "baseline_required") {
      return disabled({
        code: "baseline_required",
        label: m.access_baseline_required(),
        message: m.access_baseline_required_message(),
      });
    }
  }

  if (rule.limit && ctx.limitsReached?.has(rule.limit)) {
    return disabled({
      code: "plan_limit",
      label: m.access_plan_limit(),
      message: m.access_plan_limit_message(),
    });
  }

  return ALLOWED;
}
