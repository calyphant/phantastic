<script lang="ts">
  import {
    alterSequence,
    createSequence,
    dropSequence,
    type AlterSequenceBody,
    type CreateSequenceBody,
    type DropSequenceBody,
    type SequenceListResponse,
  } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { isInt8 } from "#lib/domain/schema/int8.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Create, change or drop a sequence (Phase 5 task 70, D25). Every number is a digit string,
  // checked against the `bigint` range with `BigInt` before preview and never turned into a JS
  // number; a change sends only the fields that differ.

  type Sequence = SequenceListResponse["sequences"][number];
  type DataType = NonNullable<CreateSequenceBody["data_type"]>;
  type Digits = `${bigint}`;
  const TYPES: readonly DataType[] = ["smallint", "integer", "bigint"];

  let {
    editing,
    mode,
    sequence = null,
  }: {
    editing: SchemaEditing;
    mode: "create" | "alter" | "drop";
    sequence?: Sequence | null;
  } = $props();

  const id = $props.id();
  let name = $state("");
  let dataType = $state<DataType>("bigint");
  // svelte-ignore state_referenced_locally
  let start = $state(sequence?.start ?? "1");
  // svelte-ignore state_referenced_locally
  let increment = $state(sequence?.increment ?? "1");
  // svelte-ignore state_referenced_locally
  let min = $state(sequence?.min_value ?? "");
  // svelte-ignore state_referenced_locally
  let max = $state(sequence?.max_value ?? "");
  let restart = $state("");
  // svelte-ignore state_referenced_locally
  let cycle = $state(sequence?.cycle ?? false);
  let cascade = $state(false);

  const bad = (text: string) => text.trim() !== "" && !isInt8(text.trim());
  const zeroIncrement = $derived(isInt8(increment.trim()) && BigInt(increment.trim()) === 0n);
  const digits = (text: string): Digits | undefined =>
    text.trim() && isInt8(text.trim()) ? (text.trim() as Digits) : undefined;

  function createDraft() {
    return {
      schema_name: editing.input.schema,
      name: name.trim(),
      data_type: dataType,
      start_value: digits(start),
      increment: digits(increment),
      min_value: digits(min) ?? null,
      max_value: digits(max) ?? null,
      cycle,
    };
  }

  /** Only the fields that changed (D25). */
  function alterDraft() {
    const out: Record<string, unknown> = {};
    if (!sequence) return out;
    if (digits(restart)) out.restart = digits(restart);
    if (digits(increment) && increment.trim() !== sequence.increment)
      out.increment = digits(increment);
    if (digits(min) && min.trim() !== sequence.min_value) out.min_value = digits(min);
    if (digits(max) && max.trim() !== sequence.max_value) out.max_value = digits(max);
    if (cycle !== sequence.cycle) out.cycle = cycle;
    return out;
  }

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<CreateSequenceBody | AlterSequenceBody | DropSequenceBody>({
    securityChange: false,
    draft: () =>
      mode === "create"
        ? createDraft()
        : mode === "alter"
          ? alterDraft()
          : { schema_name: editing.input.schema, cascade },
    send: (client, body, signal) => {
      const call = { client, connectionId: editing.input.connection.id, signal };
      // The draft is built from digit strings checked by `isInt8`, which the body's
      // number-or-string fields take as they are.
      if (mode === "create") return createSequence(call, body as never);
      if (mode === "alter" && sequence) {
        return alterSequence(call, editing.input.schema, sequence.name, body as never);
      }
      return dropSequence(call, sequence?.name ?? "", {
        ...(body as DropSequenceBody),
        schema_name: editing.input.schema,
      });
    },
  });

  // A number outside the bigint range is never sent: `digits` would leave it out of the draft, so
  // the preview waits until every field reads as one (D25).
  const incomplete = $derived(
    mode !== "drop" &&
      ([start, increment, min, max, restart].some(bad) ||
        zeroIncrement ||
        (mode === "create" && name.trim() === ""))
  );

  const title = $derived(
    mode === "create"
      ? m.schemas_new_sequence()
      : mode === "alter"
        ? m.schemas_edit_sequence({ name: sequence?.name ?? "" })
        : m.schemas_drop_sequence({ name: sequence?.name ?? "" })
  );
</script>

{#snippet number(label: string, key: string, value: string, set: (next: string) => void)}
  <div class="grid gap-1">
    <Label for={`${id}-${key}`}>{label}</Label>
    <Input
      id={`${id}-${key}`}
      class="font-mono"
      inputmode="numeric"
      {value}
      aria-invalid={bad(value) || undefined}
      oninput={(e) => {
        set(e.currentTarget.value);
        flow.edit();
      }}
    />
    {#if bad(value)}<p class="text-xs text-destructive" data-testid={`invalid-${key}`}>
        {m.schemas_number_invalid()}
      </p>{/if}
  </div>
{/snippet}

<SchemaChangePanel
  {flow}
  {title}
  target={`${editing.input.schema}.${mode === "create" ? name || "…" : (sequence?.name ?? "")}`}
  fields={["name", "start_value", "increment", "min_value", "max_value", "restart"]}
  migrationHref={editing.migrationHref}
  {incomplete}
>
  <div class="grid gap-3" data-testid="sequence-form">
    {#if mode === "drop"}
      <div class="flex items-start gap-2">
        <Checkbox
          id={`${id}-cascade`}
          bind:checked={() => cascade, (next) => ((cascade = next), flow.edit())}
        />
        <div class="grid gap-0.5">
          <Label for={`${id}-cascade`}>{m.schema_edit_cascade()}</Label>
          <span class="text-xs text-text-secondary">{m.schema_edit_cascade_hint()}</span>
        </div>
      </div>
    {:else}
      {#if mode === "create"}
        <div class="grid gap-1">
          <Label for={`${id}-name`}>{m.schemas_sequence_name()}</Label>
          <Input
            id={`${id}-name`}
            maxlength={63}
            bind:value={() => name, (next) => ((name = next), flow.edit())}
          />
        </div>
        <div class="grid gap-1">
          <Label for={`${id}-type`}>{m.schemas_sequence_type()}</Label>
          <Select.Root
            type="single"
            value={dataType}
            onValueChange={(next) => ((dataType = next as DataType), flow.edit())}
          >
            <Select.Trigger id={`${id}-type`} class="font-mono">{dataType}</Select.Trigger>
            <Select.Content>
              {#each TYPES as option (option)}<Select.Item value={option} label={option} />{/each}
            </Select.Content>
          </Select.Root>
        </div>
        {@render number(m.schemas_col_start(), "start", start, (next) => (start = next))}
      {:else}
        {@render number(
          m.schemas_sequence_restart(),
          "restart",
          restart,
          (next) => (restart = next)
        )}
      {/if}
      {@render number(
        m.schemas_col_increment(),
        "increment",
        increment,
        (next) => (increment = next)
      )}
      {#if zeroIncrement}<p class="text-xs text-destructive" data-testid="increment-zero">
          {m.schemas_increment_zero()}
        </p>{/if}
      {@render number(m.schemas_col_min(), "min", min, (next) => (min = next))}
      {@render number(m.schemas_col_max(), "max", max, (next) => (max = next))}
      <div class="flex items-center gap-2">
        <Checkbox
          id={`${id}-cycle`}
          bind:checked={() => cycle, (next) => ((cycle = next), flow.edit())}
        />
        <Label for={`${id}-cycle`}>{m.schemas_sequence_cycle()}</Label>
      </div>
    {/if}
  </div>
</SchemaChangePanel>
