import type { ApplyMode, GovernancePolicyResponse, RiskLevel } from "#lib/api/index.ts";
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
}

type Preview = Pick<Answer, "risk_level" | "next_actions">;
type Policy = Pick<GovernancePolicyResponse, "review_required_risk_levels">;

const DIRECT: readonly ApplyMode[] = ["now", "pending", "background"];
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
 */
export function offeredModes(
  preview: Preview,
  policy: Policy | null,
  requiredMode: ApplyMode | null = null
): ModeOffer {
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
