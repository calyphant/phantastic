<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import type { PolicyExpressionOperator, PolicyOperand } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import type { PolicyProblem } from "#lib/domain/schema/policy-ast.ts";
  import {
    comparisonOperators,
    group,
    isExpression,
    LOGICAL_OPERATORS,
    negate,
    ungroup,
    withOperator,
    type PolicyExpression,
  } from "#lib/domain/schema/policy-tree.ts";
  import { m } from "#paraglide/messages.js";
  import ExpressionNode from "./ExpressionNode.svelte";
  import OperandField from "./OperandField.svelte";
  import { problemText } from "./problems.ts";

  // One condition of a policy expression, drawn as a tree (Phase 5 task 56, D21): a group (`AND`,
  // `OR`, `NOT`) holds conditions; a comparison holds operands. Every action is a button, so the
  // whole tree is reachable by keyboard: join with And or Or (into a group), wrap in Not, remove
  // from the group, or unwrap a Not (out of a group). Joining stops at the depth limit.

  let {
    node,
    path,
    columns,
    operators,
    kinds,
    limits,
    problems,
    canDeepen,
    onchange,
    onremove,
  }: {
    node: PolicyExpression;
    /** The dotted request path, so a problem lands on the node that caused it. */
    path: string;
    columns: readonly string[];
    operators: readonly string[];
    kinds: readonly string[];
    limits: Record<string, number>;
    problems: readonly PolicyProblem[];
    /** Whether one more level fits under `max_expression_depth`. */
    canDeepen: boolean;
    onchange: (next: PolicyExpression) => void;
    /** Removes this condition from its group, or clears the side at the top. */
    onremove: () => void;
  } = $props();

  const mine = $derived(problems.filter((p) => p.path === path));
  const comparisons = $derived(comparisonOperators(operators));
  const joins = $derived(LOGICAL_OPERATORS.filter((op) => operators.includes(op)));
  const OPERATOR_LABEL: Partial<Record<PolicyExpressionOperator, () => string>> = {
    AND: m.policy_operator_and,
    OR: m.policy_operator_or,
  };
  const operandOf = (value: unknown): PolicyOperand =>
    value && !isExpression(value) && !Array.isArray(value)
      ? (value as PolicyOperand)
      : { kind: "literal", value: "" };
  const list = $derived(Array.isArray(node.right) ? node.right : []);
</script>

{#snippet actions()}
  <div class="flex flex-wrap gap-1">
    {#each joins as op (op)}
      <Button
        size="xs"
        variant="ghost"
        disabled={!canDeepen}
        onclick={() => onchange(group(node, op, columns[0]))}
        data-testid={`policy-join-${op}-${path}`}
        >{op === "AND" ? m.policy_join_and() : m.policy_join_or()}</Button
      >
    {/each}
    {#if operators.includes("NOT") && node.operator !== "NOT"}
      <Button size="xs" variant="ghost" disabled={!canDeepen} onclick={() => onchange(negate(node))}
        >{m.policy_wrap_not()}</Button
      >
    {/if}
    <Button
      size="xs"
      variant="ghost"
      onclick={onremove}
      aria-label={m.policy_remove_condition()}
      data-testid={`policy-remove-${path}`}><XIcon aria-hidden="true" /></Button
    >
  </div>
{/snippet}

{#snippet own()}
  {#each mine as problem (problem.code)}
    <p class="text-xs text-destructive" data-testid="policy-problem">{problemText(problem)}</p>
  {/each}
{/snippet}

{#if node.operator === "AND" || node.operator === "OR"}
  <div
    class="border-border-subtle grid gap-2 rounded-md border p-2"
    role="group"
    aria-label={node.operator === "AND" ? m.policy_group_all() : m.policy_group_any()}
    data-testid={`policy-group-${path}`}
  >
    <div class="flex flex-wrap items-center justify-between gap-1">
      <Select.Root
        type="single"
        value={node.operator}
        onValueChange={(op) => onchange({ ...node, operator: op as PolicyExpressionOperator })}
      >
        <Select.Trigger size="sm" aria-label={m.policy_group_operator()}
          >{node.operator === "AND" ? m.policy_group_all() : m.policy_group_any()}</Select.Trigger
        >
        <Select.Content>
          {#each joins as op (op)}<Select.Item
              value={op}
              label={op === "AND" ? m.policy_group_all() : m.policy_group_any()}
            />{/each}
        </Select.Content>
      </Select.Root>
      {@render actions()}
    </div>
    {#each ["left", "right"] as const as side (side)}
      {@const child = node[side]}
      {#if isExpression(child)}
        <div class="border-border-subtle border-l-2 pl-2">
          <ExpressionNode
            node={child}
            path={`${path}.${side}`}
            {columns}
            {operators}
            {kinds}
            {limits}
            {problems}
            {canDeepen}
            onchange={(next) => onchange({ ...node, [side]: next })}
            onremove={() => onchange(ungroup(node, side === "left" ? "right" : "left"))}
          />
        </div>
      {/if}
      {#if side === "left"}
        <span class="text-xs font-medium text-text-secondary"
          >{OPERATOR_LABEL[node.operator]?.()}</span
        >
      {/if}
    {/each}
    {@render own()}
  </div>
{:else if node.operator === "NOT"}
  <div
    class="border-border-subtle grid gap-2 rounded-md border p-2"
    role="group"
    aria-label={m.policy_group_not()}
  >
    <div class="flex flex-wrap items-center justify-between gap-1">
      <span class="text-sm font-medium">{m.policy_group_not()}</span>
      <div class="flex gap-1">
        <Button
          size="xs"
          variant="ghost"
          onclick={() => onchange(ungroup(node))}
          data-testid={`policy-unwrap-${path}`}>{m.policy_unwrap_not()}</Button
        >
        <Button
          size="xs"
          variant="ghost"
          onclick={onremove}
          aria-label={m.policy_remove_condition()}><XIcon aria-hidden="true" /></Button
        >
      </div>
    </div>
    {#if isExpression(node.left)}
      <div class="border-border-subtle border-l-2 pl-2">
        <ExpressionNode
          node={node.left}
          path={`${path}.left`}
          {columns}
          {operators}
          {kinds}
          {limits}
          {problems}
          {canDeepen}
          onchange={(next) => onchange({ ...node, left: next })}
          onremove={() => onremove()}
        />
      </div>
    {/if}
    {@render own()}
  </div>
{:else}
  <div class="grid gap-1" role="group" aria-label={m.policy_condition()}>
    <div class="flex flex-wrap items-start gap-1" data-testid={`policy-condition-${path}`}>
      <OperandField
        operand={operandOf(node.left)}
        path={`${path}.left`}
        label={m.policy_left()}
        {columns}
        {kinds}
        {limits}
        {problems}
        onchange={(next) => onchange({ ...node, left: next })}
      />
      <Select.Root
        type="single"
        value={node.operator}
        onValueChange={(op) => onchange(withOperator(node, op as PolicyExpressionOperator))}
      >
        <Select.Trigger
          size="sm"
          class="font-mono"
          aria-label={m.policy_operator()}
          data-testid={`policy-operator-${path}`}>{node.operator}</Select.Trigger
        >
        <Select.Content>
          {#each comparisons as op (op)}<Select.Item
              value={op}
              label={op}
              class="font-mono"
            />{/each}
        </Select.Content>
      </Select.Root>
      {#if node.operator === "IN"}
        <div class="grid gap-1" role="group" aria-label={m.policy_in_values()}>
          {#each list as item, i (i)}
            <div class="flex items-center gap-1">
              <Input
                class="h-7 w-32 font-mono text-sm"
                aria-label={m.policy_in_value({ n: i + 1 })}
                value={String(item.value ?? "")}
                oninput={(e) =>
                  onchange({
                    ...node,
                    right: list.map((v, j) =>
                      j === i ? { kind: "literal" as const, value: e.currentTarget.value } : v
                    ),
                  })}
              />
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={m.policy_in_remove({ n: i + 1 })}
                onclick={() => onchange({ ...node, right: list.filter((_, j) => j !== i) })}
                ><XIcon aria-hidden="true" /></Button
              >
            </div>
          {/each}
          <Button
            size="xs"
            variant="outline"
            class="w-fit"
            onclick={() => onchange({ ...node, right: [...list, { kind: "literal", value: "" }] })}
            >{m.policy_in_add()}</Button
          >
          {#each problems.filter((p) => p.path === `${path}.right`) as problem (problem.code)}
            <p class="text-xs text-destructive" data-testid="policy-problem">
              {problemText(problem)}
            </p>
          {/each}
        </div>
      {:else if node.operator !== "IS NULL" && node.operator !== "IS NOT NULL"}
        <OperandField
          operand={operandOf(node.right)}
          path={`${path}.right`}
          label={m.policy_right()}
          {columns}
          {kinds}
          {limits}
          {problems}
          onchange={(next) => onchange({ ...node, right: next })}
        />
      {/if}
    </div>
    <div class="flex items-center justify-end">{@render actions()}</div>
    {@render own()}
  </div>
{/if}
