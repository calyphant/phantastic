<script lang="ts">
  import {
    addEnumValue,
    createEnum,
    dropEnum,
    renameEnumValue,
    type AddEnumValueBody,
    type CreateEnumBody,
    type DropEnumBody,
    type RenameEnumValueBody,
  } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";

  // Enum writes (Phase 5 task 73, D26): create with ordered unique values, add a value after or
  // before another (never both), rename a value, drop the type. Dropping a value is never sent:
  // PostgreSQL cannot do it, and the route always answers `blocked`.

  type Mode = "create" | "add" | "rename" | "drop";
  type Body = CreateEnumBody | AddEnumValueBody | RenameEnumValueBody | DropEnumBody;

  let {
    editing,
    mode,
    name = "",
    values = [],
  }: { editing: SchemaEditing; mode: Mode; name?: string; values?: readonly string[] } = $props();

  const id = $props.id();
  let newName = $state("");
  let lines = $state("");
  let value = $state("");
  let position = $state<"end" | "after" | "before">("end");
  // svelte-ignore state_referenced_locally
  let anchor = $state(values[values.length - 1] ?? "");
  // svelte-ignore state_referenced_locally
  let oldValue = $state(values[0] ?? "");
  let cascade = $state(false);

  const parsed = $derived(
    lines
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
  );
  const repeated = $derived(new Set(parsed).size !== parsed.length);

  function draft(): Body {
    const schema_name = editing.input.schema;
    switch (mode) {
      case "create":
        return { schema_name, name: newName.trim(), values: parsed };
      case "add":
        return {
          schema_name,
          value: value.trim(),
          ...(position === "after"
            ? { after: anchor }
            : position === "before"
              ? { before: anchor }
              : {}),
        };
      case "rename":
        return { schema_name, old_value: oldValue, new_value: value.trim() };
      case "drop":
        return { schema_name, cascade };
    }
  }

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<Body>({
    securityChange: false,
    draft,
    send: (client, body, signal) => {
      const call = { client, connectionId: editing.input.connection.id, signal };
      const sent = { ...body, schema_name: editing.input.schema } as never;
      if (mode === "create") return createEnum(call, sent);
      if (mode === "add") return addEnumValue(call, name, sent);
      if (mode === "rename") return renameEnumValue(call, name, sent);
      return dropEnum(call, name, sent);
    },
  });

  // What the server would refuse waits here instead: a create with no name, no values or a value
  // twice, and an add or rename with no value.
  const incomplete = $derived(
    mode === "create"
      ? newName.trim() === "" || parsed.length === 0 || repeated
      : mode === "add" || mode === "rename"
        ? value.trim() === ""
        : false
  );

  const TITLES: Record<Mode, () => string> = {
    create: m.schemas_new_enum,
    add: () => m.schemas_add_value({ name }),
    rename: () => m.schemas_rename_value({ name }),
    drop: () => m.schemas_drop_enum({ name }),
  };
</script>

{#snippet valueSelect(label: string, inputId: string, current: string, set: (next: string) => void)}
  <div class="grid gap-1">
    <Label for={inputId}>{label}</Label>
    <Select.Root
      type="single"
      value={current}
      onValueChange={(next) => next && (set(next), flow.edit())}
    >
      <Select.Trigger id={inputId} class="font-mono">{current || "…"}</Select.Trigger>
      <Select.Content>
        {#each values as option (option)}<Select.Item value={option} label={option} />{/each}
      </Select.Content>
    </Select.Root>
  </div>
{/snippet}

<SchemaChangePanel
  {flow}
  title={TITLES[mode]()}
  target={`${editing.input.schema}.${mode === "create" ? newName || "…" : name}`}
  fields={["name", "values", "value", "new_value"]}
  migrationHref={editing.migrationHref}
  {incomplete}
>
  <div class="grid gap-3" data-testid="enum-form">
    {#if mode === "create"}
      <div class="grid gap-1">
        <Label for={`${id}-name`}>{m.schemas_enum_name()}</Label>
        <Input
          id={`${id}-name`}
          maxlength={63}
          bind:value={() => newName, (next) => ((newName = next), flow.edit())}
        />
      </div>
      <div class="grid gap-1">
        <Label for={`${id}-values`}>{m.schemas_enum_values()}</Label>
        <Textarea
          id={`${id}-values`}
          class="font-mono"
          rows={5}
          aria-describedby={`${id}-values-hint`}
          bind:value={() => lines, (next) => ((lines = next), flow.edit())}
        />
        <span id={`${id}-values-hint`} class="text-xs text-text-secondary"
          >{m.schemas_enum_values_hint()}</span
        >
        {#if repeated}<p class="text-xs text-destructive">
            {m.schemas_enum_values_repeated()}
          </p>{/if}
      </div>
    {:else if mode === "add"}
      <div class="grid gap-1">
        <Label for={`${id}-value`}>{m.schemas_enum_value()}</Label>
        <Input
          id={`${id}-value`}
          bind:value={() => value, (next) => ((value = next), flow.edit())}
        />
      </div>
      <div class="grid gap-1">
        <Label for={`${id}-position`}>{m.schemas_enum_position()}</Label>
        <Select.Root
          type="single"
          value={position}
          onValueChange={(next) => ((position = next as typeof position), flow.edit())}
        >
          <Select.Trigger id={`${id}-position`}
            >{position === "end"
              ? m.schemas_enum_at_end()
              : position === "after"
                ? m.schemas_enum_after()
                : m.schemas_enum_before()}</Select.Trigger
          >
          <Select.Content>
            <Select.Item value="end" label={m.schemas_enum_at_end()} />
            <Select.Item value="after" label={m.schemas_enum_after()} />
            <Select.Item value="before" label={m.schemas_enum_before()} />
          </Select.Content>
        </Select.Root>
      </div>
      {#if position !== "end"}
        <!-- Named by its position, so it is told apart from the new value's field above. -->
        {@render valueSelect(
          position === "after" ? m.schemas_enum_after() : m.schemas_enum_before(),
          `${id}-anchor`,
          anchor,
          (next) => (anchor = next)
        )}
      {/if}
    {:else if mode === "rename"}
      {@render valueSelect(
        m.schemas_enum_old_value(),
        `${id}-old`,
        oldValue,
        (next) => (oldValue = next)
      )}
      <div class="grid gap-1">
        <Label for={`${id}-new`}>{m.schemas_enum_new_value()}</Label>
        <Input id={`${id}-new`} bind:value={() => value, (next) => ((value = next), flow.edit())} />
      </div>
    {:else}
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
    {/if}
  </div>
</SchemaChangePanel>
