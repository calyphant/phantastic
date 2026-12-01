<script lang="ts">
  import {
    addCheck,
    addPrimaryKey,
    addUnique,
    type AddCheckConstraintBody,
    type AddPrimaryKeyBody,
    type AddUniqueConstraintBody,
    type CheckOperator,
  } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Add a constraint (Phase 5 task 49, D18): a primary key (offered only while the table has
  // none), a unique constraint, or a check of one column, one operator and one value. The kind
  // decides the route; one flow serves all three, since the body is rebuilt on each preview.

  type Kind = "pk" | "unique" | "check";
  type Body = AddPrimaryKeyBody | AddUniqueConstraintBody | AddCheckConstraintBody;
  const OPERATORS: readonly CheckOperator[] = [
    ">",
    ">=",
    "<",
    "<=",
    "=",
    "!=",
    "IS NULL",
    "IS NOT NULL",
  ];
  const NO_VALUE = new Set<CheckOperator>(["IS NULL", "IS NOT NULL"]);

  let {
    editing,
    table,
    columns,
    hasPrimaryKey,
  }: { editing: SchemaEditing; table: string; columns: readonly string[]; hasPrimaryKey: boolean } =
    $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let kind = $state<Kind>(hasPrimaryKey ? "unique" : "pk");
  let name = $state("");
  let chosen = $state<string[]>([]);
  let checkColumn = $state("");
  let operator = $state<CheckOperator>(">=");
  let value = $state("");

  const fallbackName = $derived(
    kind === "pk"
      ? `${table}_pkey`
      : kind === "unique"
        ? `${table}_${chosen.join("_") || "x"}_key`
        : `${table}_${checkColumn || "x"}_check`
  );

  /** A number when the text reads as one, so `>= 0` is sent as a number, else the text. */
  const valueOf = (text: string): string | number => {
    const trimmed = text.trim();
    return trimmed !== "" && Number.isFinite(Number(trimmed)) ? Number(trimmed) : trimmed;
  };

  function draft(): Body {
    const base = { schema_name: editing.input.schema, table, name: name.trim() || fallbackName };
    if (kind === "check") {
      return {
        ...base,
        column_name: checkColumn,
        constraint: NO_VALUE.has(operator) ? { operator } : { operator, value: valueOf(value) },
      };
    }
    return { ...base, columns: chosen };
  }

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<Body>({
    securityChange: false,
    draft,
    send: (client, body, signal) => {
      const call = { client, connectionId: editing.input.connection.id, signal };
      const sent = { ...body, schema_name: editing.input.schema };
      if (kind === "check") return addCheck(call, sent as AddCheckConstraintBody & typeof sent);
      if (kind === "pk") return addPrimaryKey(call, sent as AddPrimaryKeyBody & typeof sent);
      return addUnique(call, sent as AddUniqueConstraintBody & typeof sent);
    },
  });

  function toggle(column: string, on: boolean) {
    chosen = on ? [...chosen, column] : chosen.filter((c) => c !== column);
    flow.edit();
  }
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_add_constraint()}
  target={`${editing.input.schema}.${table}`}
  fields={["name", "columns", "column_name", "constraint.value"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-3" data-testid="add-constraint-form">
    <RadioGroup.Root
      value={kind}
      onValueChange={(next) => {
        kind = next as Kind;
        flow.edit();
      }}
      aria-label={m.schema_edit_constraint_kind()}
    >
      {#if !hasPrimaryKey}
        <div class="flex items-center gap-2">
          <RadioGroup.Item value="pk" id={`${id}-pk`} />
          <Label for={`${id}-pk`}>{m.schema_edit_constraint_pk()}</Label>
        </div>
      {/if}
      <div class="flex items-center gap-2">
        <RadioGroup.Item value="unique" id={`${id}-unique`} />
        <Label for={`${id}-unique`}>{m.schema_edit_constraint_unique()}</Label>
      </div>
      <div class="flex items-center gap-2">
        <RadioGroup.Item value="check" id={`${id}-check`} />
        <Label for={`${id}-check`}>{m.schema_edit_constraint_check()}</Label>
      </div>
    </RadioGroup.Root>
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_constraint_name()}</Label>
      <Input
        id={`${id}-name`}
        maxlength={63}
        placeholder={fallbackName}
        bind:value={() => name, (next) => ((name = next), flow.edit())}
      />
    </div>
    {#if kind === "check"}
      <div class="grid grid-cols-3 gap-2">
        <div class="grid gap-1">
          <Label for={`${id}-check-column`}>{m.schema_edit_check_column()}</Label>
          <Select.Root
            type="single"
            value={checkColumn}
            onValueChange={(next) => ((checkColumn = next), flow.edit())}
          >
            <Select.Trigger id={`${id}-check-column`}>{checkColumn || "…"}</Select.Trigger>
            <Select.Content>
              {#each columns as column (column)}<Select.Item value={column} label={column} />{/each}
            </Select.Content>
          </Select.Root>
        </div>
        <div class="grid gap-1">
          <Label for={`${id}-operator`}>{m.schema_edit_check_operator()}</Label>
          <Select.Root
            type="single"
            value={operator}
            onValueChange={(next) => ((operator = next as CheckOperator), flow.edit())}
          >
            <Select.Trigger id={`${id}-operator`} class="font-mono">{operator}</Select.Trigger>
            <Select.Content>
              {#each OPERATORS as option (option)}<Select.Item
                  value={option}
                  label={option}
                />{/each}
            </Select.Content>
          </Select.Root>
        </div>
        {#if !NO_VALUE.has(operator)}
          <div class="grid gap-1">
            <Label for={`${id}-value`}>{m.schema_edit_check_value()}</Label>
            <Input
              id={`${id}-value`}
              class="font-mono"
              bind:value={() => value, (next) => ((value = next), flow.edit())}
            />
          </div>
        {/if}
      </div>
    {:else}
      <fieldset class="grid gap-1">
        <legend class="mb-1 text-sm font-medium">{m.schema_edit_index_columns()}</legend>
        {#each columns as column (column)}
          <div class="flex items-center gap-2">
            <Checkbox
              id={`${id}-col-${column}`}
              bind:checked={() => chosen.includes(column), (on) => toggle(column, on)}
            />
            <Label for={`${id}-col-${column}`} class="font-mono">{column}</Label>
          </div>
        {/each}
      </fieldset>
    {/if}
  </div>
</SchemaChangePanel>
