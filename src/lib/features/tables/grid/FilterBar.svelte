<script lang="ts">
  import FilterIcon from "@lucide/svelte/icons/filter";
  import XIcon from "@lucide/svelte/icons/x";
  import type { ColumnInfo, RowFilter } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import {
    encodeFilter,
    filterOperators,
    type FilterInput,
    type FilterOperator,
  } from "#lib/domain/tables/grid.ts";
  import { pgKind } from "#lib/domain/values/pg-type.ts";
  import { encodingType } from "#lib/domain/values/editor-kind.ts";
  import { valueRefusalMessage } from "#lib/features/values/messages.ts";
  import { m } from "#paraglide/messages.js";

  // The grid's filters (D6). Each column offers the operators its kind allows; a masked or range
  // column offers none and is not listed. Values are encoded as the column reads them, so a
  // filter on a `bigint` key is sent as strings. Filters stay in page state, never in the URL.

  let {
    columns,
    sensitive,
    filters,
    onchange,
    preset,
  }: {
    columns: readonly ColumnInfo[];
    sensitive: readonly string[];
    filters: readonly RowFilter[];
    onchange: (filters: RowFilter[]) => void;
    /** A column to start the next filter on, from the column menu. */
    preset?: string | null;
  } = $props();

  const OPERATORS = {
    eq: m.grid_op_eq,
    neq: m.grid_op_neq,
    gt: m.grid_op_gt,
    gte: m.grid_op_gte,
    lt: m.grid_op_lt,
    lte: m.grid_op_lte,
    like: m.grid_op_like,
    ilike: m.grid_op_ilike,
    is_null: m.grid_op_is_null,
    is_not_null: m.grid_op_is_not_null,
    in: m.grid_op_in,
  } satisfies Record<FilterOperator, () => string>;

  const filterable = $derived(
    columns.filter((c) => filterOperators(c, sensitive.includes(c.name)).length > 0)
  );

  let open = $state(false);
  let columnName = $state("");
  let operator = $state<FilterOperator>("eq");
  let text = $state("");
  let refusal = $state<string | null>(null);

  const column = $derived(filterable.find((c) => c.name === columnName));
  const operators = $derived(
    column ? filterOperators(column, sensitive.includes(column.name)) : []
  );
  const needsValue = $derived(operator !== "is_null" && operator !== "is_not_null");
  const isBoolean = $derived(
    column !== undefined &&
      (() => {
        const kind = pgKind(encodingType(column));
        return !kind.array && kind.kind === "boolean";
      })()
  );

  export function startOn(name: string) {
    columnName = name;
    open = true;
  }

  $effect(() => {
    if (preset) startOn(preset);
  });

  // A column change keeps the operator only when the new column offers it.
  $effect(() => {
    if (operators.length > 0 && !operators.includes(operator)) operator = operators[0];
  });

  $effect(() => {
    if (open && !columnName && filterable[0]) columnName = filterable[0].name;
  });

  function inputOf(): FilterInput {
    if (!needsValue) return undefined;
    if (isBoolean) return text === "true";
    if (operator === "in") {
      return text
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "");
    }
    return text;
  }

  function apply(event: SubmitEvent) {
    event.preventDefault();
    if (!column) return;
    const encoded = encodeFilter(column, operator, inputOf(), sensitive.includes(column.name));
    if (!encoded.ok) {
      refusal = valueRefusalMessage(encoded.reason);
      return;
    }
    refusal = null;
    onchange([...filters, encoded.filter]);
    text = "";
    open = false;
  }

  const describe = (filter: RowFilter) => {
    const op = OPERATORS[filter.operator]();
    if (filter.operator === "is_null" || filter.operator === "is_not_null")
      return `${filter.column} ${op}`;
    const value = Array.isArray(filter.value)
      ? filter.value.map(String).join(", ")
      : String(filter.value);
    return `${filter.column} ${op} ${value}`;
  };
</script>

<div class="flex flex-wrap items-center gap-2" data-testid="filter-bar">
  <Popover.Root bind:open>
    <Popover.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="outline" size="sm" disabled={filterable.length === 0}>
          <FilterIcon aria-hidden="true" />{m.grid_filter_add()}
        </Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content class="w-80" align="start">
      <form class="flex flex-col gap-3" onsubmit={apply} data-testid="filter-form">
        <div class="flex flex-col gap-1.5">
          <Label for="filter-column">{m.grid_filter_column()}</Label>
          <Select.Root type="single" bind:value={columnName}>
            <Select.Trigger id="filter-column" class="w-full">{columnName}</Select.Trigger>
            <Select.Content>
              {#each filterable as c (c.name)}
                <Select.Item value={c.name} label={c.name}>{c.name}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        <div class="flex flex-col gap-1.5">
          <Label for="filter-operator">{m.grid_filter_operator()}</Label>
          <Select.Root
            type="single"
            bind:value={() => operator, (next) => (operator = next as FilterOperator)}
          >
            <Select.Trigger id="filter-operator" class="w-full"
              >{OPERATORS[operator]()}</Select.Trigger
            >
            <Select.Content>
              {#each operators as op (op)}
                <Select.Item value={op} label={OPERATORS[op]()}>{OPERATORS[op]()}</Select.Item>
              {/each}
            </Select.Content>
          </Select.Root>
        </div>
        {#if needsValue}
          <div class="flex flex-col gap-1.5">
            <Label for="filter-value">{m.grid_filter_value()}</Label>
            {#if isBoolean}
              <Select.Root type="single" bind:value={text}>
                <Select.Trigger id="filter-value" class="w-full">{text || "…"}</Select.Trigger>
                <Select.Content>
                  <Select.Item value="true" label="true">true</Select.Item>
                  <Select.Item value="false" label="false">false</Select.Item>
                </Select.Content>
              </Select.Root>
            {:else}
              <Input
                id="filter-value"
                bind:value={text}
                aria-invalid={refusal ? "true" : undefined}
                aria-describedby="filter-hint filter-refusal"
                autocomplete="off"
              />
            {/if}
            <p id="filter-hint" class="text-xs text-text-secondary">
              {#if operator === "in"}{m.grid_filter_values_hint()}{:else if operator === "like" || operator === "ilike"}{m.grid_like_hint()}{/if}
            </p>
            <p id="filter-refusal" role="alert" class="text-xs text-destructive">{refusal ?? ""}</p>
          </div>
        {/if}
        <Button type="submit" size="sm">{m.grid_filter_apply()}</Button>
      </form>
    </Popover.Content>
  </Popover.Root>

  {#if filterable.length === 0}
    <span class="text-xs text-text-secondary">{m.grid_filter_none_available()}</span>
  {/if}

  {#if filters.length > 0}
    <ul class="flex flex-wrap items-center gap-1.5" aria-label={m.grid_filters_label()}>
      {#each filters as filter, index (index)}
        <li
          class="flex items-center gap-1 rounded-md border bg-surface-subtle py-0.5 pr-0.5 pl-2 text-xs"
        >
          <span class="font-mono">{describe(filter)}</span>
          <Button
            variant="ghost"
            size="icon"
            class="size-6"
            aria-label={m.grid_filter_remove({ filter: describe(filter) })}
            onclick={() => onchange(filters.filter((_, i) => i !== index))}
          >
            <XIcon aria-hidden="true" />
          </Button>
        </li>
      {/each}
    </ul>
    <Button variant="link" size="sm" onclick={() => onchange([])}>{m.grid_filter_clear()}</Button>
  {/if}
</div>
