import type {
  SchemaChangeApplyMode,
  SchemaChangePolicyDecision,
  SchemaChangePolicyEvaluationInput,
  SchemaChangeRiskBucket,
} from "./types";

const ALLOWED_APPLY_MODES_BY_RISK: Record<SchemaChangeRiskBucket, readonly SchemaChangeApplyMode[]> = {
  safe: ["now", "background", "queued", "pending", "review_required"],
  normal: ["now", "background", "queued", "pending", "review_required"],
  risky: ["background", "queued", "pending", "review_required"],
  destructive: ["pending", "review_required"],
  "security-sensitive": ["pending", "review_required"],
};

function normalizeRiskBucket(
  riskBucket: SchemaChangeRiskBucket | "security_sensitive"
): SchemaChangeRiskBucket {
  return riskBucket === "security_sensitive" ? "security-sensitive" : riskBucket;
}

function requiresConfirmation(riskBucket: SchemaChangeRiskBucket): boolean {
  return riskBucket === "destructive" || riskBucket === "security-sensitive" || riskBucket === "risky";
}

export function evaluateSchemaChangePolicy(
  input: SchemaChangePolicyEvaluationInput
): SchemaChangePolicyDecision {
  const reasons: string[] = [];
  const warnings: string[] = [];

  if (input.dry_run === true && input.apply_mode != null) {
    reasons.push("dry_run and apply_mode are mutually exclusive.");
  }

  const riskBucket = normalizeRiskBucket(input.risk_bucket as SchemaChangeRiskBucket | "security_sensitive");
  const applyMode = input.apply_mode;
  if (applyMode == null) {
    return {
      status: reasons.length > 0 ? "reject" : "allow",
      reasons,
      warnings,
      requires_confirmation: false,
    };
  }

  const allowedApplyModes = ALLOWED_APPLY_MODES_BY_RISK[riskBucket];
  if (!allowedApplyModes.includes(applyMode)) {
    reasons.push(
      `apply_mode \"${applyMode}\" is not allowed for risk bucket \"${riskBucket}\".`
    );
  }

  const confirmationNeeded = requiresConfirmation(riskBucket);
  if (confirmationNeeded) {
    if (!input.confirmation.requires_confirmation) {
      warnings.push(`Risk bucket \"${riskBucket}\" should request confirmation.`);
    }

    if (input.confirmation.requires_confirmation && !input.confirmation.confirmed) {
      return {
        status: reasons.length > 0 ? "reject" : "requires_confirmation",
        reasons,
        warnings,
        requires_confirmation: true,
      };
    }
  }

  if (riskBucket === "destructive" && applyMode === "pending") {
    warnings.push("Destructive changes queued as pending should be explicitly reviewed before apply.");
  }

  if (riskBucket === "security-sensitive" && applyMode === "pending") {
    warnings.push("Security-sensitive changes are pending and should receive additional reviewer scrutiny.");
  }

  if (reasons.length > 0) {
    return { status: "reject", reasons, warnings, requires_confirmation: false };
  }

  return {
    status: warnings.length > 0 ? "warn" : "allow",
    reasons,
    warnings,
    requires_confirmation: false,
  };
}
