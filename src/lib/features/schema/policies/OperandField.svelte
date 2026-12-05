<script lang="ts">
  import type { PolicyOperand } from "#lib/api/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import type { PolicyProblem } from "#lib/domain/schema/policy-ast.ts";
  import { m } from "#paraglide/messages.js";
  import { problemText } from "./problems.ts";

  // One leaf of a policy condition (Phase 5 task 56, D21): a column, a literal, the signed-in
  // user, a token claim, or the database user or role, from the kinds the server offers. A claim
  // or text literal shows its length once it nears the server's limit.

  type Kind = PolicyOperand["kind"];
  type LiteralType = "text" | "number" | "true" | "false" | "null";

  let {
    operand,
    path,
    label,
    columns,
    kinds,
    limits,
    problems,
    onchange,
  }: {
    operand: PolicyOperand;
    path: string;
    /** Names the pair of controls for assistive technology: "Left value", "Right value". */
    label: string;
    columns: readonly string[];
    kinds: readonly string[];
    limits: Record<string, number>;
    problems: readonly PolicyProblem[];
    onchange: (next: PolicyOperand) => void;
  } = $props();

  const KIND_LABEL: Record<Kind, () => string> = {
    column: m.policy_operand_column,
    literal: m.policy_operand_literal,
    auth_uid: m.policy_operand_auth_uid,
    auth_jwt_claim: m.policy_operand_claim,
    current_user: m.policy_operand_current_user,
    current_role: m.policy_operand_current_role,
  };
  const LITERAL_LABEL: Record<LiteralType, () => string> = {
    text: m.policy_literal_text,
    number: m.policy_literal_number,
    true: m.policy_literal_true,
    false: m.policy_literal_false,
    null: m.policy_literal_null,
  };

  const offered = $derived((kinds as Kind[]).filter((k) => k in KIND_LABEL));
  const literalType = $derived<LiteralType>(
    operand.value === null || operand.value === undefined
      ? "null"
      : typeof operand.value === "number"
        ? "number"
        : typeof operand.value === "boolean"
          ? operand.value
            ? "true"
            : "false"
          : "text"
  );
  const mine = $derived(problems.filter((p) => p.path === path));

  function setKind(kind: Kind) {
    switch (kind) {
      case "column":
        return onchange({ kind, column: columns[0] ?? "" });
      case "literal":
        return onchange({ kind, value: "" });
      case "auth_jwt_claim":
        return onchange({ kind, claim: "sub" });
      default:
        return onchange({ kind });
    }
  }
  function setLiteralType(type: LiteralType) {
    const value =
      type === "text"
        ? ""
        : type === "number"
          ? 0
          : type === "true"
            ? true
            : type === "false"
              ? false
              : null;
    onchange({ kind: "literal", value });
  }

  /** "12/128" once a length passes four fifths of its limit. */
  function nearing(length: number, limit: number | undefined): string | null {
    return limit && length > limit * 0.8 ? m.policy_length({ length, limit }) : null;
  }
</script>

<div class="flex flex-wrap items-start gap-1" role="group" aria-label={label}>
  <Select.Root type="single" value={operand.kind} onValueChange={(next) => setKind(next as Kind)}>
    <Select.Trigger
      size="sm"
      aria-label={m.policy_operand_kind({ side: label })}
      data-testid={`operand-kind-${path}`}>{KIND_LABEL[operand.kind]()}</Select.Trigger
    >
    <Select.Content>
      {#each offered as kind (kind)}<Select.Item value={kind} label={KIND_LABEL[kind]()} />{/each}
    </Select.Content>
  </Select.Root>

  {#if operand.kind === "column"}
    <Select.Root
      type="single"
      value={operand.column ?? ""}
      onValueChange={(column) => onchange({ kind: "column", column })}
    >
      <Select.Trigger
        size="sm"
        class="font-mono"
        aria-label={m.policy_operand_column_of({ side: label })}
        data-testid={`operand-column-${path}`}
        >{operand.column || m.policy_operand_choose_column()}</Select.Trigger
      >
      <Select.Content>
        {#each columns as column (column)}<Select.Item
            value={column}
            label={column}
            class="font-mono"
          />{/each}
      </Select.Content>
    </Select.Root>
  {:else if operand.kind === "literal"}
    <Select.Root
      type="single"
      value={literalType}
      onValueChange={(next) => setLiteralType(next as LiteralType)}
    >
      <Select.Trigger size="sm" aria-label={m.policy_literal_type({ side: label })}
        >{LITERAL_LABEL[literalType]()}</Select.Trigger
      >
      <Select.Content>
        {#each Object.keys(LITERAL_LABEL) as LiteralType[] as type (type)}<Select.Item
            value={type}
            label={LITERAL_LABEL[type]()}
          />{/each}
      </Select.Content>
    </Select.Root>
    {#if literalType === "text"}
      {@const text = String(operand.value ?? "")}
      <div class="grid gap-0.5">
        <Input
          class="h-7 w-40 font-mono text-sm"
          aria-label={m.policy_literal_value({ side: label })}
          value={text}
          oninput={(e) => onchange({ kind: "literal", value: e.currentTarget.value })}
          data-testid={`operand-value-${path}`}
        />
        {#if nearing(text.length, limits.literal_string_max_length)}
          <span class="text-xs text-text-secondary"
            >{nearing(text.length, limits.literal_string_max_length)}</span
          >
        {/if}
      </div>
    {:else if literalType === "number"}
      <Input
        type="number"
        class="h-7 w-28 font-mono text-sm"
        aria-label={m.policy_literal_value({ side: label })}
        value={String(operand.value)}
        oninput={(e) => {
          const next = e.currentTarget.valueAsNumber;
          onchange({ kind: "literal", value: Number.isFinite(next) ? next : 0 });
        }}
      />
    {/if}
  {:else if operand.kind === "auth_jwt_claim"}
    {@const claim = operand.claim ?? ""}
    <div class="grid gap-0.5">
      <Input
        class="h-7 w-36 font-mono text-sm"
        aria-label={m.policy_claim_name({ side: label })}
        value={claim}
        oninput={(e) => onchange({ kind: "auth_jwt_claim", claim: e.currentTarget.value })}
      />
      {#if nearing(claim.length, limits.jwt_claim_max_length)}
        <span class="text-xs text-text-secondary"
          >{nearing(claim.length, limits.jwt_claim_max_length)}</span
        >
      {/if}
    </div>
  {/if}

  {#each mine as problem (problem.code)}
    <p class="basis-full text-xs text-destructive" data-testid="policy-problem">
      {problemText(problem)}
    </p>
  {/each}
</div>
