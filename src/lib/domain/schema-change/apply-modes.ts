import type { ApplyMode, GovernancePolicyResponse, RiskLevel } from "#lib/api/index.ts";
import type { Blocker } from "#lib/domain/access/can.ts";
import type { Answer } from "./machine.ts";

// Which apply modes the console offers for a previewed change (schema.md, step 3). No field
// lists the allowed modes, so they come from the preview's `risk_level` and `next_actions` and the
// governance policy's `review_required_risk_levels`. `queued` is never offered: it behaves like
// `pending` on the server, and the console shows one of them, labelled "Save for later".

export interface ModeOffer {
  /** In the order to show them; the first is the default unless `preferred` says otherwise. */
  modes: ApplyMode[];
  preferred: ApplyMode;
  /** The policy requires review at this risk level, so the change cannot be applied directly. */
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

type Preview = Pick<Answer, "risk_level" | "next_actions">;
type Policy = Pick<GovernancePolicyResponse, "review_required_risk_levels">;

const DIRECT: readonly ApplyMode[] = ["now", "pending", "background"];
/** The modes that run SQL on the connection; the others only register the change. */
const RUNS: ReadonlySet<ApplyMode> = new Set(["now", "background"]);
const REVIEWED: readonly ApplyMode[] = ["review_required", "pending"];
const OFFERABLE = new Set<ApplyMode>(["now", "pending", "review_required", "background"]);

const RISK_LEVELS = new Set<string>([
  "safe",
  "normal",
  "risky",
  "destructive",
  "security_sensitive",
]);

const isRiskLevel = (level: unknown): level is RiskLevel =>
  typeof level === "string" && RISK_LEVELS.has(level);

const isOfferable = (code: string): code is ApplyMode => OFFERABLE.has(code as ApplyMode);

/**
 * The modes on offer.
 *
 * - `requiredMode` (after `MIGRATION_REGISTRATION_REQUIRED`) is the only mode offered.
 * - A policy of `null` could not be read: only `pending` is offered, since it registers the
 *   change and runs nothing, so no review rule can be skipped by mistake.
 * - A risk level that is missing or not one the console knows counts as `risky` (C48).
 * - When the level is in `review_required_risk_levels`, `now` and `background` are dropped and
 *   `review_required` is offered.
 * - A `next_actions` code that names an offerable mode is preferred, and `review_required` named
 *   there is offered even when the policy does not list the level: the server asked for it (C1).
 * - `applyBlocked` drops `now` and `background`, whatever else applies, since the server refuses
 *   them on that connection before any SQL runs.
 */
export function offeredModes(
  preview: Preview,
  policy: Policy | null,
  requiredMode: ApplyMode | null = null,
  applyBlocked: Blocker | null = null
): ModeOffer {
  const offer = choose(preview, policy, requiredMode);
  if (!applyBlocked) return { ...offer, applyBlocked: null };
  const modes = offer.modes.filter((mode) => !RUNS.has(mode));
  const kept = modes.length > 0 ? modes : (["pending"] as ApplyMode[]);
  const preferred = kept.includes(offer.preferred) ? offer.preferred : kept[0];
  return { ...offer, modes: kept, preferred, applyBlocked };
}

function choose(
  preview: Preview,
  policy: Policy | null,
  requiredMode: ApplyMode | null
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
  const reviewRequired = policy.review_required_risk_levels.includes(level);
  const named = (preview.next_actions ?? []).map((action) => action.code).filter(isOfferable);

  let modes = [...(reviewRequired ? REVIEWED : DIRECT)];
  if (named.includes("review_required") && !modes.includes("review_required")) {
    modes = [...modes, "review_required"];
  }
  const preferred = named.find((mode) => modes.includes(mode)) ?? modes[0];
  return { modes, preferred, reviewRequired, policyUnknown: false };
}
