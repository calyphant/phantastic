import type { ApplyMode, GovernancePolicyResponse, RiskLevel } from "#lib/api/index.ts";
import type { Blocker } from "#lib/domain/access/can.ts";
import type { Answer } from "./machine.ts";

// Which apply modes the console offers for a previewed change (schema.md, step 3). No field
// lists the allowed modes. schema-editor.md (2026-11-30) names the three cases where the registry
// holds an explicit `now` or `background` for review, so the console offers review in exactly
// those: the preview's `risk_level` is in the policy's `review_required_risk_levels`, a policy or
// row-level-security change is `security_sensitive`, or `conflicts` holds one at `review_required`
// or `hard_block` severity. `next_actions` never names a mode, so it plays no part. `queued` is
// never offered: it behaves like `pending` on the server, and the console shows one of them,
// labelled "Save for later".

export interface ModeOffer {
  /** In the order to show them; the first is the default unless `preferred` says otherwise. */
  modes: ApplyMode[];
  preferred: ApplyMode;
  /** The server would hold a direct apply for review, so the change cannot be applied directly. */
  reviewRequired: boolean;
  /** The policy could not be read, so only the mode that runs nothing is offered. */
  policyUnknown: boolean;
  /**
   * Why the change cannot run on this connection now (`can("schema.apply")` refused: read-only,
   * no `CREATE` on the schema, or unverified access). `now` and `background` are then dropped and
   * the change can only be registered to apply later (migrations.md, 2026-11-25).
   */
  applyBlocked: Blocker | null;
}

type Preview = Pick<Answer, "risk_level" | "conflicts">;
type Policy = Pick<GovernancePolicyResponse, "review_required_risk_levels">;

export interface OfferContext {
  /** Set after `MIGRATION_REGISTRATION_REQUIRED`: the only mode the server accepts. */
  requiredMode?: ApplyMode | null;
  /** Why `can("schema.apply")` refused, or `null` when the connection can apply. */
  applyBlocked?: Blocker | null;
  /**
   * The route changes a policy or row-level security. Such a change at `security_sensitive` is
   * always held for review, whatever the policy lists (schema-editor.md).
   */
  securityChange?: boolean;
}

const DIRECT: readonly ApplyMode[] = ["now", "pending", "background"];
/** The modes that run SQL on the connection; the others only register the change. */
const RUNS: ReadonlySet<ApplyMode> = new Set(["now", "background"]);
const REVIEWED: readonly ApplyMode[] = ["review_required", "pending"];

const RISK_LEVELS = new Set<string>([
  "safe",
  "normal",
  "risky",
  "destructive",
  "security_sensitive",
]);

const isRiskLevel = (level: unknown): level is RiskLevel =>
  typeof level === "string" && RISK_LEVELS.has(level);

/** Conflict severities the registry holds for review (schema-editor.md, Migration Registration). */
const HELD_SEVERITIES = new Set<string>(["review_required", "hard_block"]);

/**
 * The modes on offer.
 *
 * - `requiredMode` (after `MIGRATION_REGISTRATION_REQUIRED`) is the only mode offered.
 * - A policy of `null` could not be read: only `pending` is offered, since it registers the
 *   change and runs nothing, so no review rule can be skipped by mistake.
 * - A risk level that is missing or not one the console knows counts as `risky` (C48).
 * - When the server would hold a direct apply for review (see the file comment), `now` and
 *   `background` are dropped and `review_required` is offered (C1: the rules are the server's).
 * - `applyBlocked` drops `now` and `background`, whatever else applies, since the server refuses
 *   them on that connection before any SQL runs.
 */
export function offeredModes(
  preview: Preview,
  policy: Policy | null,
  context: OfferContext = {}
): ModeOffer {
  const { requiredMode = null, applyBlocked = null, securityChange = false } = context;
  const offer = choose(preview, policy, requiredMode, securityChange);
  if (!applyBlocked) return { ...offer, applyBlocked: null };
  const modes = offer.modes.filter((mode) => !RUNS.has(mode));
  const kept = modes.length > 0 ? modes : (["pending"] as ApplyMode[]);
  const preferred = kept.includes(offer.preferred) ? offer.preferred : kept[0];
  return { ...offer, modes: kept, preferred, applyBlocked };
}

function choose(
  preview: Preview,
  policy: Policy | null,
  requiredMode: ApplyMode | null,
  securityChange: boolean
): Omit<ModeOffer, "applyBlocked"> {
  if (requiredMode) {
    return {
      modes: [requiredMode],
      preferred: requiredMode,
      reviewRequired: false,
      policyUnknown: false,
    };
  }
  if (policy === null) {
    return { modes: ["pending"], preferred: "pending", reviewRequired: false, policyUnknown: true };
  }

  const level = isRiskLevel(preview.risk_level) ? preview.risk_level : "risky";
  const reviewRequired =
    policy.review_required_risk_levels.includes(level) ||
    (securityChange && level === "security_sensitive") ||
    (preview.conflicts ?? []).some((conflict) => HELD_SEVERITIES.has(conflict.severity));

  const modes = [...(reviewRequired ? REVIEWED : DIRECT)];
  return { modes, preferred: modes[0], reviewRequired, policyUnknown: false };
}
