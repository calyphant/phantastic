import type {
  GovernancePolicyReadResponse,
  GovernancePolicyResponse,
  WorkspaceRole,
} from "#lib/api/index.ts";
import { RISK_LEVELS } from "#lib/domain/migrations/vocab.ts";
import { m } from "#paraglide/messages.js";

// The governance policy, field by field (Phase 6 tasks 48 to 50, D20). The page shows the
// effective policy to everyone and the connection's own policy beside it, field by field, with
// "Inherited" where the explicit policy is silent; the form edits the same fields. The groups
// are the plan's: review and approvals, backups, apply windows, force apply, branches, revert,
// retention, SQL redaction, restore. Bounds are the generated zod schema's
// (`zGovernancePolicyUpdateRequest`), so the form refuses a value the server would refuse.

export type GovernanceTab = "policy" | "windows" | "force" | "diagnostics";

/** The tabs a role sees: viewers and editors read Policy and Apply windows; admins see all four. */
export function governanceTabs(role: WorkspaceRole | null | undefined): GovernanceTab[] {
  const tabs: GovernanceTab[] = ["policy", "windows"];
  if (role === "owner" || role === "admin") tabs.push("force", "diagnostics");
  return tabs;
}

export type PolicyFieldKind =
  | "risk-list"
  | "role-list"
  | "bool"
  | "number"
  | "min-approvals"
  | "redaction"
  | "text-list"
  | "role-min"
  | "severity";

export interface PolicyField {
  key: keyof GovernancePolicyResponse;
  label: () => string;
  kind: PolicyFieldKind;
  min?: number;
  max?: number;
}

export interface PolicyGroup {
  id: string;
  label: () => string;
  fields: PolicyField[];
}

export const POLICY_GROUPS: PolicyGroup[] = [
  {
    id: "review",
    label: m.governance_group_review,
    fields: [
      {
        key: "review_required_risk_levels",
        label: m.governance_field_review_required,
        kind: "risk-list",
      },
      {
        key: "min_approvals_by_risk",
        label: m.governance_field_min_approvals,
        kind: "min-approvals",
      },
      { key: "self_approval_allowed", label: m.governance_field_self_approval, kind: "bool" },
    ],
  },
  {
    id: "backups",
    label: m.governance_group_backups,
    fields: [
      {
        key: "backup_required_risk_levels",
        label: m.governance_field_backup_required,
        kind: "risk-list",
      },
      {
        key: "backup_freshness_minutes",
        label: m.governance_field_backup_freshness,
        kind: "number",
        min: 1,
        max: 525600,
      },
    ],
  },
  {
    id: "windows",
    label: m.governance_group_windows,
    fields: [
      {
        key: "apply_window_required_risk_levels",
        label: m.governance_field_window_required,
        kind: "risk-list",
      },
    ],
  },
  {
    id: "force",
    label: m.governance_group_force,
    fields: [
      {
        key: "force_apply_allowed_roles",
        label: m.governance_field_force_roles,
        kind: "role-list",
      },
      {
        key: "force_apply_bypass_apply_windows",
        label: m.governance_field_force_bypass,
        kind: "bool",
      },
      {
        key: "emergency_force_apply_allowed",
        label: m.governance_field_emergency_force,
        kind: "bool",
      },
      {
        key: "emergency_force_rewind_allowed",
        label: m.governance_field_emergency_rewind,
        kind: "bool",
      },
    ],
  },
  {
    id: "branches",
    label: m.governance_group_branches,
    fields: [
      {
        key: "active_series_switch_allowed_roles",
        label: m.governance_field_active_roles,
        kind: "role-list",
      },
    ],
  },
  {
    id: "revert",
    label: m.governance_group_revert,
    fields: [
      { key: "rollback_to_allowed", label: m.governance_field_rollback_to, kind: "bool" },
      { key: "rewind_allowed", label: m.governance_field_rewind_allowed, kind: "bool" },
      {
        key: "rewind_requires_reversible_only",
        label: m.governance_field_rewind_reversible,
        kind: "bool",
      },
      {
        key: "rewind_max_hops",
        label: m.governance_field_rewind_hops,
        kind: "number",
        min: 1,
        max: 10000,
      },
      {
        key: "rewind_backup_freshness_minutes",
        label: m.governance_field_rewind_backup_freshness,
        kind: "number",
        min: 1,
        max: 525600,
      },
      {
        key: "rewind_approval_role_min",
        label: m.governance_field_rewind_role_min,
        kind: "role-min",
      },
    ],
  },
  {
    id: "retention",
    label: m.governance_group_retention,
    fields: [
      {
        key: "event_retention_days",
        label: m.governance_field_event_retention,
        kind: "number",
        min: 1,
        max: 3650,
      },
      {
        key: "bundle_retention_days",
        label: m.governance_field_bundle_retention,
        kind: "number",
        min: 1,
        max: 3650,
      },
      {
        key: "ai_advisory_retention_days",
        label: m.governance_field_ai_retention,
        kind: "number",
        min: 1,
        max: 3650,
      },
    ],
  },
  {
    id: "redaction",
    label: m.governance_group_redaction,
    fields: [
      {
        key: "sql_preview_redaction_policy",
        label: m.governance_group_redaction,
        kind: "redaction",
      },
    ],
  },
  {
    id: "restore",
    label: m.governance_group_restore,
    fields: [
      { key: "pre_restore_local_only", label: m.governance_field_pre_restore_local, kind: "bool" },
      {
        key: "pre_restore_retention_days",
        label: m.governance_field_pre_restore_retention,
        kind: "number",
        min: 1,
        max: 3650,
      },
      {
        key: "pre_restore_retention_hold_days",
        label: m.governance_field_pre_restore_hold,
        kind: "number",
        min: 1,
        max: 3650,
      },
      {
        key: "pre_restore_snapshot_required",
        label: m.governance_field_pre_restore_snapshot,
        kind: "bool",
      },
      {
        key: "restore_notification_channels",
        label: m.governance_field_restore_channels,
        kind: "text-list",
      },
      {
        key: "restore_reconcile_max_severity",
        label: m.governance_field_restore_severity,
        kind: "severity",
      },
      {
        key: "handpick_max_tables",
        label: m.governance_field_handpick_max,
        kind: "number",
        min: 1,
        max: 100000,
      },
    ],
  },
];

/** The risk levels `min_approvals_by_risk` writes, one entry per level (D20). */
export const APPROVAL_RISK_LEVELS = RISK_LEVELS;

/**
 * A restore-reconcile severity's words ("safe" | "lossy" | "destructive"). A value this build
 * does not know is shown as given, never guessed (C43).
 */
export function severityLabel(severity: string): string {
  if (severity === "safe") return m.governance_severity_safe();
  if (severity === "lossy") return m.governance_severity_lossy();
  if (severity === "destructive") return m.governance_severity_destructive();
  return severity;
}

/**
 * Whether the explicit policy leaves a field unset, so the view reads "Inherited": no explicit
 * policy at all, or the field itself is `null` or `undefined`. An empty list is a set value
 * (nothing needs review), not an unset one.
 */
export function isInherited(explicit: GovernancePolicyResponse | null, value: unknown): boolean {
  return explicit === null || value === null || value === undefined;
}

/** The policy the form seeds from and compares against: what is in effect now (D20). */
export function effectivePolicy(
  read: GovernancePolicyReadResponse
): GovernancePolicyResponse | null {
  return read.effective_policy ?? read.policy;
}
