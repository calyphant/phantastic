<script lang="ts">
  import { alterTrigger, type AlterTriggerBody, type TableDetailResponse } from "#lib/api/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Change a trigger (Phase 5 task 62, D34): its enable state and its name, both in one body when
  // both change. Disabled and Replica only stop it running here, so they say why they are risky.

  type State = NonNullable<AlterTriggerBody["enable_state"]>;
  type Trigger = NonNullable<TableDetailResponse["triggers"]>[number];

  let { editing, table, trigger }: { editing: SchemaEditing; table: string; trigger: Trigger } =
    $props();

  const id = $props.id();
  // svelte-ignore state_referenced_locally
  let name = $state(trigger.name);
  // svelte-ignore state_referenced_locally
  let enableState = $state<State>(trigger.enable_state ?? "origin");

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<AlterTriggerBody>({
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      ...(enableState !== (trigger.enable_state ?? "origin") ? { enable_state: enableState } : {}),
      ...(name.trim() && name.trim() !== trigger.name ? { new_name: name.trim() } : {}),
    }),
    send: (client, body, signal) =>
      alterTrigger(
        { client, connectionId: editing.input.connection.id, signal },
        table,
        trigger.name,
        {
          ...body,
          schema_name: editing.input.schema,
        }
      ),
  });

  const STATES: { value: State; label: () => string; reason?: () => string }[] = [
    { value: "origin", label: m.table_page_trigger_origin },
    {
      value: "disabled",
      label: m.table_page_trigger_disabled,
      reason: m.schema_edit_trigger_state_disabled_reason,
    },
    {
      value: "replica",
      label: m.table_page_trigger_replica,
      reason: m.schema_edit_trigger_state_replica_reason,
    },
    { value: "always", label: m.table_page_trigger_always },
  ];
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_edit_trigger({ name: trigger.name })}
  target={`${editing.input.schema}.${table}.${trigger.name}`}
  fields={["new_name", "enable_state"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-3">
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_new_name()}</Label>
      <Input
        id={`${id}-name`}
        maxlength={63}
        bind:value={() => name, (next) => ((name = next), flow.edit())}
      />
    </div>
    <fieldset class="grid gap-1">
      <legend class="mb-1 text-sm font-medium">{m.schema_edit_trigger_state()}</legend>
      <RadioGroup.Root
        value={enableState}
        onValueChange={(next) => ((enableState = next as State), flow.edit())}
      >
        {#each STATES as option (option.value)}
          <div class="flex items-start gap-2">
            <RadioGroup.Item value={option.value} id={`${id}-${option.value}`} />
            <div class="grid">
              <Label for={`${id}-${option.value}`}>{option.label()}</Label>
              {#if option.reason}<span class="text-xs text-text-secondary">{option.reason()}</span
                >{/if}
            </div>
          </div>
        {/each}
      </RadioGroup.Root>
    </fieldset>
  </div>
</SchemaChangePanel>
