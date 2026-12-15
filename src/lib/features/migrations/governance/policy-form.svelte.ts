import {
  isApiError,
  migrationRefusal,
  newIdempotencyKey,
  putGovernancePolicy,
  type Client,
  type GovernancePolicyReadResponse,
  type GovernancePolicyResponse,
  type GovernancePolicyUpdateRequest,
  type RewindApprovalRoleMinimum,
  type RiskLevel,
  type RestoreReconcileSeverity,
  type SqlRedactionPolicyInput,
  type WorkspaceRole,
} from "#lib/api/index.ts";
import {
  APPROVAL_RISK_LEVELS,
  POLICY_GROUPS,
  effectivePolicy,
} from "#lib/domain/migrations/policy.ts";
import { m } from "#paraglide/messages.js";
import { SvelteSet } from "svelte/reactivity";

// The policy editor (Phase 6 task 50, D20): the owner's draft over the effective policy, one
// idempotency key per intent, kept across a resend after a lost answer and renewed only after a
// success (C14, C49). Save sends only the fields that changed, with `expected_version` from the
// read. A version mismatch does not lose the draft: the form reloads the policy, rebases the
// fields the owner did not touch onto the new effective policy, keeps the touched ones, and the
// next save carries the new version. A second click while a save is out does nothing.

type DraftValue =
  | string[]
  | boolean
  | string
  | Record<string, string>
  | {
      redact_literals: boolean | null;
      redact_all_sql: boolean | null;
      replacement: string;
      max_length: string;
      sensitive_keywords: string;
    };

type Draft = Record<string, DraftValue>;

const toNumberText = (value: number | null | undefined): string =>
  value === null || value === undefined ? "" : String(value);

function convert(policy: GovernancePolicyResponse | null, key: string): DraftValue {
  const value = policy?.[key as keyof GovernancePolicyResponse];
  if (key === "min_approvals_by_risk") {
    const record = (value ?? {}) as Record<string, number>;
    return Object.fromEntries(
      APPROVAL_RISK_LEVELS.map((level) => [
        level,
        record[level] === undefined ? "" : String(record[level]),
      ])
    );
  }
  if (key === "sql_preview_redaction_policy") {
    const redaction = value as
      GovernancePolicyResponse["sql_preview_redaction_policy"] | null | undefined;
    return {
      redact_literals: redaction?.redact_literals ?? null,
      redact_all_sql: redaction?.redact_all_sql ?? null,
      replacement: redaction?.replacement ?? "",
      max_length: toNumberText(redaction?.max_length),
      sensitive_keywords: (redaction?.sensitive_keywords ?? []).join(", "),
    };
  }
  if (key === "restore_notification_channels")
    return (value as string[] | null | undefined)?.join(", ") ?? "";
  if (Array.isArray(value)) return [...value] as string[];
  if (typeof value === "number") return toNumberText(value);
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value;
  return "";
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const RISK_WORDS: Record<string, () => string> = {
  safe: () => m.risk_safe(),
  normal: () => m.risk_normal(),
  risky: () => m.risk_risky(),
  destructive: () => m.risk_destructive(),
  security_sensitive: () => m.risk_security_sensitive(),
};

/**
 * An unsatisfiable-policy refusal (2026-12-13), worded with its counts: how many approvals
 * the policy asks for, for which risk, against how many owners and admins could give them.
 * `null` when the detail is unreadable, so the caller falls back to the server's message.
 */
function unsatisfiableMessage(error: unknown): string | null {
  if (!isApiError(error)) return null;
  const detail = error.detail;
  if (typeof detail !== "object" || detail === null || Array.isArray(detail)) return null;
  const record = detail as Record<string, unknown>;
  const required = record.required_approvals;
  const eligible = record.eligible_reviewers;
  const risk = record.risk_level;
  if (typeof required !== "number" || typeof eligible !== "number" || typeof risk !== "string") {
    return null;
  }
  return m.governance_approvals_unsatisfiable({
    required: String(required),
    eligible: String(eligible),
    risk: RISK_WORDS[risk]?.() ?? risk,
  });
}

export class PolicyEditor {
  /** The draft, keyed by policy field; the component binds its inputs to it. */
  draft = $state<Draft>({});
  sending = $state(false);
  /** A save that failed for a reason the person can act on. */
  problem = $state<string | null>(null);
  saved = $state(false);
  /** The last save hit a version mismatch; the draft is kept and the version is refreshed. */
  stale = $state(false);

  #key = newIdempotencyKey();
  #baseline: GovernancePolicyResponse | null = null;
  #expectedVersion = 1;
  #touched = new SvelteSet<string>();

  constructor(read: GovernancePolicyReadResponse | (() => GovernancePolicyReadResponse)) {
    this.reseed(typeof read === "function" ? read() : read, false);
  }

  /** Fields the owner changed, against the baseline the draft was seeded from. */
  get hasChanges(): boolean {
    return POLICY_GROUPS.some((group) =>
      group.fields.some(
        (field) => !same(this.draft[field.key], convert(this.#baseline, String(field.key)))
      )
    );
  }

  /** A validation failure, or null when the draft can be sent. */
  get validationProblem(): string | null {
    for (const group of POLICY_GROUPS) {
      for (const field of group.fields) {
        const value = this.draft[field.key];
        if (field.kind === "role-list" && Array.isArray(value) && value.length === 0) {
          return `${field.label()}: ${m.governance_field_roles_empty()}`;
        }
        if (field.kind === "number" && typeof value === "string" && value !== "") {
          const parsed = Number(value);
          if (
            !Number.isInteger(parsed) ||
            parsed < (field.min ?? 1) ||
            parsed > (field.max ?? Number.MAX_SAFE_INTEGER)
          ) {
            return `${field.label()}: ${m.governance_number_hint({ min: field.min ?? 1, max: field.max ?? 0 })}`;
          }
        }
        if (field.kind === "min-approvals") {
          const record = value as Record<string, string>;
          for (const level of APPROVAL_RISK_LEVELS) {
            const text = record[level];
            if (text !== "" && (!Number.isInteger(Number(text)) || Number(text) < 0)) {
              return `${field.label()}: ${m.governance_number_hint({ min: 0, max: 99 })}`;
            }
          }
        }
      }
    }
    return null;
  }

  touch(key: string): void {
    this.#touched.add(key);
    this.saved = false;
  }

  /**
   * Reseed from a fresh read. Untouched fields follow the new effective policy; touched fields
   * keep the owner's edits, so a version mismatch never discards them (D20).
   */
  reseed(read: GovernancePolicyReadResponse, keepDraft: boolean): void {
    const next = effectivePolicy(read);
    const version = next?.version ?? read.policy?.version ?? this.#expectedVersion;
    if (!keepDraft || this.#baseline === null) {
      this.#baseline = next;
      this.#expectedVersion = version;
      this.draft = Object.fromEntries(
        POLICY_GROUPS.flatMap((group) =>
          group.fields.map((field) => [field.key, convert(next, String(field.key))])
        )
      );
      this.#touched = new SvelteSet();
      return;
    }
    for (const group of POLICY_GROUPS) {
      for (const field of group.fields) {
        if (!this.#touched.has(String(field.key))) {
          this.draft[field.key] = convert(next, String(field.key));
        }
      }
    }
    this.#baseline = next;
    this.#expectedVersion = version;
  }

  /** The body for the next save, or null when nothing changed or the draft is invalid. */
  changedBody(): GovernancePolicyUpdateRequest | null {
    if (!this.hasChanges || this.validationProblem) return null;
    const body: GovernancePolicyUpdateRequest = {
      expected_version: this.#expectedVersion,
      idempotency_key: this.#key,
    };
    for (const group of POLICY_GROUPS) {
      for (const field of group.fields) {
        const key = String(field.key);
        const draft = this.draft[field.key];
        const baseline = convert(this.#baseline, key);
        if (same(draft, baseline)) continue;
        switch (field.kind) {
          case "risk-list":
            (body as Record<string, unknown>)[key] = draft as RiskLevel[];
            break;
          case "role-list":
            (body as Record<string, unknown>)[key] = draft as WorkspaceRole[];
            break;
          case "bool":
            (body as Record<string, unknown>)[key] = draft as boolean;
            break;
          case "number":
            (body as Record<string, unknown>)[key] = draft === "" ? null : Number(draft as string);
            break;
          case "min-approvals": {
            const record = draft as Record<string, string>;
            (body as Record<string, unknown>)[key] = Object.fromEntries(
              APPROVAL_RISK_LEVELS.filter((level) => record[level] !== "").map((level) => [
                level,
                Number(record[level]),
              ])
            );
            break;
          }
          case "redaction": {
            const redaction = draft as {
              redact_literals: boolean | null;
              redact_all_sql: boolean | null;
              replacement: string;
              max_length: string;
              sensitive_keywords: string;
            };
            const input: SqlRedactionPolicyInput = {
              redact_literals: redaction.redact_literals,
              redact_all_sql: redaction.redact_all_sql,
              replacement: redaction.replacement === "" ? null : redaction.replacement,
              max_length: redaction.max_length === "" ? null : Number(redaction.max_length),
              sensitive_keywords:
                redaction.sensitive_keywords === ""
                  ? null
                  : redaction.sensitive_keywords
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean),
            };
            body.sql_preview_redaction_policy = input;
            break;
          }
          case "text-list":
            (body as Record<string, unknown>)[key] =
              draft === ""
                ? []
                : (draft as string)
                    .split(",")
                    .map((item) => item.trim())
                    .filter(Boolean);
            break;
          case "role-min":
            (body as Record<string, unknown>)[key] =
              draft === "" ? null : (draft as RewindApprovalRoleMinimum);
            break;
          case "severity":
            (body as Record<string, unknown>)[key] =
              draft === "" ? null : (draft as RestoreReconcileSeverity);
            break;
        }
      }
    }
    return body;
  }

  /**
   * Saves the changed fields. Returns whether the caller should refetch the policy: always after
   * a save attempt that needs a fresh version, and after a success so the view shows the new
   * explicit policy.
   */
  async save(
    client: Client,
    connectionId: string,
    signal: AbortSignal,
    environmentId?: string | null
  ): Promise<{ ok: boolean; refetch: boolean }> {
    const body = this.changedBody();
    if (this.sending || !body) return { ok: false, refetch: false };
    this.sending = true;
    this.problem = null;
    this.saved = false;
    try {
      await putGovernancePolicy(client, connectionId, body, signal, environmentId ?? undefined);
      this.#key = newIdempotencyKey();
      this.stale = false;
      this.saved = true;
      return { ok: true, refetch: true };
    } catch (error) {
      if (signal.aborted) return { ok: false, refetch: false };
      const refusal = migrationRefusal(error);
      if (refusal?.code === "OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH") {
        // The key stays: the next save is a retry of the same intent (C14).
        this.stale = true;
        this.problem = m.governance_stale();
        return { ok: false, refetch: true };
      }
      if (refusal?.code === "APPROVALS_UNSATISFIABLE") {
        // No reviewer pool can meet the count (2026-12-13): the count has to change, or an
        // owner or admin has to be added — the detail says by how much.
        this.problem = unsatisfiableMessage(error) ?? refusal.message;
        return { ok: false, refetch: false };
      }
      this.problem = refusal?.message ? refusal.message : m.error_network();
      return { ok: false, refetch: false };
    } finally {
      this.sending = false;
    }
  }
}
