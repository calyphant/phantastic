<script lang="ts">
  import type { PolicyCapabilities } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { depth, describe, type PolicyProblem } from "#lib/domain/schema/policy-ast.ts";
  import { newComparison, type PolicyExpression } from "#lib/domain/schema/policy-tree.ts";
  import { m } from "#paraglide/messages.js";
  import ExpressionNode from "./ExpressionNode.svelte";
  import { problemText } from "./problems.ts";

  // One side of a policy, `using` or `with_check` (Phase 5 task 56, D21): the tree from the
  // operators and operand kinds `policy-capabilities` offers, the depth shown once it nears
  // `max_expression_depth`, and the plain reading of what was built.

  let {
    side,
    label,
    hint,
    value,
    columns,
    capabilities,
    problems,
    onchange,
  }: {
    side: "using" | "with_check";
    label: string;
    hint: string;
    value: PolicyExpression | null;
    columns: readonly string[];
    capabilities: PolicyCapabilities;
    problems: readonly PolicyProblem[];
    onchange: (next: PolicyExpression | null) => void;
  } = $props();

  const max = $derived(capabilities.limits.max_expression_depth);
  const levels = $derived(depth(value));
  const canDeepen = $derived(!max || levels < max);
  const headingId = $props.id();
</script>

<section class="grid gap-2" aria-labelledby={headingId} data-testid={`policy-side-${side}`}>
  <div>
    <h3 id={headingId} class="text-sm font-medium">{label}</h3>
    <p class="text-xs text-text-secondary">{hint}</p>
  </div>
  {#if value}
    <ExpressionNode
      node={value}
      path={side}
      {columns}
      operators={capabilities.expression_operators}
      kinds={capabilities.operand_kinds}
      limits={capabilities.limits}
      {problems}
      {canDeepen}
      {onchange}
      onremove={() => onchange(null)}
    />
    {#if max && levels >= max - 2}
      <p class="text-xs text-text-secondary" data-testid={`policy-depth-${side}`}>
        {m.policy_depth({ depth: levels, limit: max })}
      </p>
    {/if}
    <p class="rounded-md bg-muted px-2 py-1 text-sm" data-testid={`policy-reading-${side}`}>
      {describe(value)}
    </p>
  {:else}
    <Button
      size="sm"
      variant="outline"
      class="w-fit"
      onclick={() => onchange(newComparison(columns[0]))}
      data-testid={`policy-add-${side}`}>{m.policy_add_condition()}</Button
    >
    {#each problems.filter((p) => p.path === side) as problem (problem.code)}
      <p class="text-xs text-destructive" data-testid="policy-problem">{problemText(problem)}</p>
    {/each}
  {/if}
</section>
