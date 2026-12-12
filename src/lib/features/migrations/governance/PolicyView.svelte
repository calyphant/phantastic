<script lang="ts">
  import type { GovernancePolicyReadResponse, GovernancePolicyResponse } from "#lib/api/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { riskEntry } from "#lib/components/badges/risk.ts";
  import { roleName } from "#lib/domain/access/can.ts";
  import {
    POLICY_GROUPS,
    effectivePolicy,
    isInherited,
    severityLabel,
    type PolicyField,
  } from "#lib/domain/migrations/policy.ts";
  import { m } from "#paraglide/messages.js";

  // The policy as read (Phase 6 task 49, D20): the effective policy beside what this connection
  // sets itself, field by field, grouped. Where the explicit policy is silent the row reads
  // "Inherited" instead of repeating the effective value as if the connection had set it.

  let { read }: { read: GovernancePolicyReadResponse } = $props();

  const effective = $derived(effectivePolicy(read));
  const explicit = $derived(read.policy);

  const riskLabel = (level: string) =>
    level === "security_sensitive" ? m.risk_security_sensitive() : riskEntry(level).entry.label();
  const listOf = (value: unknown, label: (item: string) => string) =>
    Array.isArray(value)
      ? value.length === 0
        ? m.governance_none()
        : value.map((item) => label(String(item))).join(", ")
      : m.governance_not_set();

  /** The effective value of one field, worded. `null` is "Not set", never guessed (C43). */
  function format(field: PolicyField, policy: GovernancePolicyResponse | null): string {
    const value = policy?.[field.key];
    if (value === null || value === undefined) return m.governance_not_set();
    switch (field.kind) {
      case "risk-list":
        return listOf(value, riskLabel);
      case "role-list":
        return listOf(value, (role) => roleName(role as never));
      case "bool":
        return value === true ? m.governance_yes() : m.governance_no();
      case "number":
        return String(value);
      case "min-approvals": {
        const entries = Object.entries(value as Record<string, number>);
        return entries.length === 0
          ? m.governance_none()
          : entries.map(([level, count]) => `${riskLabel(level)}: ${count}`).join(", ");
      }
      case "redaction": {
        const policy = value as GovernancePolicyResponse["sql_preview_redaction_policy"];
        const parts = [
          `${m.governance_field_redact_literals()}: ${policy.redact_literals === true ? m.governance_yes() : policy.redact_literals === false ? m.governance_no() : m.governance_not_set()}`,
          `${m.governance_field_redact_all()}: ${policy.redact_all_sql === true ? m.governance_yes() : policy.redact_all_sql === false ? m.governance_no() : m.governance_not_set()}`,
        ];
        if (policy.replacement)
          parts.push(`${m.governance_field_redaction_replacement()}: ${policy.replacement}`);
        if (policy.max_length !== null)
          parts.push(`${m.governance_field_redaction_max_length()}: ${policy.max_length}`);
        if (policy.sensitive_keywords?.length)
          parts.push(
            `${m.governance_field_redaction_keywords()}: ${policy.sensitive_keywords.join(", ")}`
          );
        return parts.join(" · ");
      }
      case "text-list":
        return listOf(value, (item) => item);
      case "role-min":
        return typeof value === "string" ? roleName(value as never) : m.governance_not_set();
      case "severity":
        return typeof value === "string" ? severityLabel(value) : m.governance_not_set();
    }
  }
</script>

<div data-testid="policy-view" class="grid gap-6">
  <p class="text-sm text-text-secondary">{m.governance_policy_lead()}</p>
  {#each POLICY_GROUPS as group (group.id)}
    <section aria-labelledby={`policy-group-${group.id}`} data-testid={`policy-group-${group.id}`}>
      <h3 id={`policy-group-${group.id}`} class="mb-2 text-base font-semibold">{group.label()}</h3>
      <dl class="grid gap-px overflow-hidden rounded-md border border-border bg-border">
        {#each group.fields as field (field.key)}
          {@const inherited = isInherited(explicit, explicit?.[field.key])}
          <div
            class="grid gap-1 bg-background px-3 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-baseline"
            data-testid={`policy-field-${String(field.key)}`}
          >
            <dt class="text-sm font-medium">{field.label()}</dt>
            <dd class="text-sm">
              <span class="text-xs text-text-secondary">{m.governance_effective()}: </span>{format(
                field,
                effective
              )}
            </dd>
            <dd class="text-sm">
              <span class="text-xs text-text-secondary">{m.governance_explicit()}: </span>
              {#if inherited}
                <Badge variant="secondary" data-testid={`policy-inherited-${String(field.key)}`}
                  >{m.governance_inherited()}</Badge
                >
              {:else}
                {format(field, explicit)}
              {/if}
            </dd>
          </div>
        {/each}
      </dl>
    </section>
  {/each}
</div>
