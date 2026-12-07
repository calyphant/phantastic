<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    createTrigger,
    listTriggerFunctions,
    workspace,
    type CreateTriggerBody,
    type TableDetailResponse,
  } from "#lib/api/index.ts";
  import Combobox, { type ComboboxItem } from "#lib/components/combobox/Combobox.svelte";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import {
    checkTrigger,
    triggerBody,
    type TriggerDraft,
    type TriggerEvent,
    type TriggerLevel,
    type TriggerProblem,
    type TriggerTiming,
  } from "#lib/domain/schema/trigger-draft.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";

  // Create a trigger (Phase 5 task 61, D34). The function comes from every schema's trigger
  // functions, read when the panel opens; the rules the server refuses are checked first, so the
  // preview only starts on a draft the server would take.

  let { editing, detail }: { editing: SchemaEditing; detail: TableDetailResponse } = $props();

  const id = $props.id();
  const scope = $derived(workspace(editing.input.workspaceId));
  const functions = createQuery(() => ({
    queryKey: schemaKeys.triggerFunctions(scope, editing.input.connection.id),
    queryFn: ({ signal }) =>
      listTriggerFunctions(browserClient(scope), editing.input.connection.id, signal),
  }));
  const items = $derived<ComboboxItem[]>(
    (functions.data?.functions ?? []).map((f) => ({
      value: `${f.schema}.${f.name}`,
      label: `${f.schema}.${f.name}`,
      ...(f.owning_extension
        ? { hint: m.schema_edit_trigger_function_extension({ extension: f.owning_extension }) }
        : {}),
    }))
  );

  // svelte-ignore state_referenced_locally
  let draft = $state<TriggerDraft>({
    name: "",
    timing: detail.kind === "view" ? "INSTEAD OF" : "BEFORE",
    events: ["UPDATE"],
    level: "ROW",
    updateColumns: [],
    functionSchema: "",
    functionName: "",
  });
  const problems = $derived(checkTrigger(draft, detail.kind));

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<CreateTriggerBody>({
    securityChange: false,
    draft: () => ({ schema_name: editing.input.schema, ...triggerBody(draft) }),
    send: (client, body, signal) =>
      createTrigger({ client, connectionId: editing.input.connection.id, signal }, detail.name, {
        ...body,
        schema_name: editing.input.schema,
      }),
  });

  function set(patch: Partial<TriggerDraft>) {
    draft = { ...draft, ...patch };
    flow.edit();
  }
  function toggleEvent(event: TriggerEvent, on: boolean) {
    set({ events: on ? [...draft.events, event] : draft.events.filter((e) => e !== event) });
  }
  function toggleColumn(column: string, on: boolean) {
    set({
      updateColumns: on
        ? [...draft.updateColumns, column]
        : draft.updateColumns.filter((c) => c !== column),
    });
  }

  const timings = $derived<readonly TriggerTiming[]>(
    detail.kind === "view" ? ["INSTEAD OF"] : ["BEFORE", "AFTER"]
  );
  const EVENTS: readonly TriggerEvent[] = ["INSERT", "UPDATE", "DELETE", "TRUNCATE"];
  const PROBLEM: Record<TriggerProblem, () => string> = {
    name_required: m.schema_edit_trigger_problem_name_required,
    function_required: m.schema_edit_trigger_problem_function_required,
    event_required: m.schema_edit_trigger_problem_event_required,
    event_repeated: m.schema_edit_trigger_problem_event_repeated,
    instead_of_view_only: m.schema_edit_trigger_problem_instead_of_view_only,
    instead_of_row_only: m.schema_edit_trigger_problem_instead_of_row_only,
    truncate_statement_only: m.schema_edit_trigger_problem_truncate_statement_only,
    update_columns_need_update: m.schema_edit_trigger_problem_update_columns_need_update,
  };
</script>

{#snippet problem(field: keyof typeof problems)}
  {@const code = problems[field]}
  {#if code}<p class="text-xs text-destructive" data-testid={`trigger-problem-${field}`}>
      {PROBLEM[code]()}
    </p>{/if}
{/snippet}

<SchemaChangePanel
  {flow}
  title={m.schema_edit_add_trigger()}
  target={`${editing.input.schema}.${detail.name}`}
  fields={["name", "function_name", "events"]}
  migrationHref={editing.migrationHref}
  incomplete={Object.values(problems).some(Boolean)}
>
  <div class="grid gap-3" data-testid="trigger-form">
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_trigger_name()}</Label>
      <Input
        id={`${id}-name`}
        maxlength={63}
        value={draft.name}
        oninput={(e) => set({ name: e.currentTarget.value })}
      />
      {@render problem("name")}
    </div>
    <Combobox
      {items}
      id={`${id}-function`}
      value={draft.functionName ? `${draft.functionSchema}.${draft.functionName}` : undefined}
      label={m.schema_edit_trigger_function()}
      placeholder={m.schema_edit_trigger_function()}
      onValueChange={(value) => {
        const dot = value.indexOf(".");
        set({ functionSchema: value.slice(0, dot), functionName: value.slice(dot + 1) });
      }}
    />
    <ReadStatus query={functions} what={m.schema_read_trigger_functions()} />
    {@render problem("function")}
    <fieldset class="grid gap-1">
      <legend class="mb-1 text-sm font-medium">{m.schema_edit_trigger_timing()}</legend>
      <RadioGroup.Root
        value={draft.timing}
        onValueChange={(next) => set({ timing: next as TriggerTiming })}
        class="flex gap-4"
      >
        {#each timings as timing (timing)}
          <div class="flex items-center gap-2">
            <RadioGroup.Item value={timing} id={`${id}-timing-${timing}`} />
            <Label for={`${id}-timing-${timing}`}>{timing}</Label>
          </div>
        {/each}
      </RadioGroup.Root>
      {@render problem("timing")}
    </fieldset>
    <fieldset class="grid gap-1">
      <legend class="mb-1 text-sm font-medium">{m.schema_edit_trigger_events()}</legend>
      <div class="flex flex-wrap gap-4">
        {#each EVENTS as event (event)}
          <div class="flex items-center gap-2">
            <Checkbox
              id={`${id}-event-${event}`}
              bind:checked={() => draft.events.includes(event), (on) => toggleEvent(event, on)}
            />
            <Label for={`${id}-event-${event}`}>{event}</Label>
          </div>
        {/each}
      </div>
      {@render problem("events")}
    </fieldset>
    <fieldset class="grid gap-1">
      <legend class="mb-1 text-sm font-medium">{m.schema_edit_trigger_level()}</legend>
      <RadioGroup.Root
        value={draft.level}
        onValueChange={(next) => set({ level: next as TriggerLevel })}
        class="flex gap-4"
      >
        <div class="flex items-center gap-2">
          <RadioGroup.Item value="ROW" id={`${id}-level-row`} />
          <Label for={`${id}-level-row`}>{m.schema_edit_trigger_level_row()}</Label>
        </div>
        <div class="flex items-center gap-2">
          <RadioGroup.Item value="STATEMENT" id={`${id}-level-statement`} />
          <Label for={`${id}-level-statement`}>{m.schema_edit_trigger_level_statement()}</Label>
        </div>
      </RadioGroup.Root>
      {@render problem("level")}
    </fieldset>
    {#if draft.events.includes("UPDATE")}
      <fieldset class="grid gap-1">
        <legend class="mb-1 text-sm font-medium">{m.schema_edit_trigger_update_of()}</legend>
        {#each detail.columns ?? [] as column (column.name)}
          <div class="flex items-center gap-2">
            <Checkbox
              id={`${id}-col-${column.name}`}
              bind:checked={
                () => draft.updateColumns.includes(column.name),
                (on) => toggleColumn(column.name, on)
              }
            />
            <Label for={`${id}-col-${column.name}`} class="font-mono">{column.name}</Label>
          </div>
        {/each}
      </fieldset>
    {/if}
    {@render problem("update_columns")}
    <p class="text-xs text-text-secondary">{m.schema_edit_trigger_when_note()}</p>
  </div>
</SchemaChangePanel>
