import type {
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
  | "connection_unknown"
  | "baseline_required"
  | "plan_limit";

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

/** What a connection says about writing. `undefined` means not known, which is not writable. */
export interface ConnectionAccess {
  readOnly: boolean | undefined;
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
 * A connection's write state. connections.md says an absent `privileges` report means the same as
 * the conservative default, which is read-only.
 */
export function connectionAccess(
  connection: Pick<ConnectionResponse, "capabilities" | "lifecycle_state">
): ConnectionAccess {
  return {
    readOnly: connection.capabilities?.privileges?.is_read_only ?? true,
    lifecycle: connection.lifecycle_state,
  };
}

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

  if (rule.writableConnection || rule.baseline) {
    const connection = ctx.connection;
    const unknown =
      !connection ||
      (rule.writableConnection && connection.readOnly === undefined) ||
      (rule.baseline && connection.lifecycle === undefined);
    if (unknown) {
      return disabled({ code: "connection_unknown", label: m.access_connection_unknown() });
    }
    if (rule.writableConnection && connection.readOnly) {
      return disabled({
        code: "read_only_connection",
        label: m.access_read_only_connection(),
        message: m.access_read_only_connection_message(),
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
