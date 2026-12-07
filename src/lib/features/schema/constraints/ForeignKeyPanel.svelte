<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    addForeignKey,
    alterForeignKey,
    browserClient,
    getTableDetail,
    listSchemas,
    listSchemaTables,
    workspace,
    type AddForeignKeyBody,
    type AlterForeignKeyBody,
    type ForeignKeyInfo,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";

  // Add a foreign key, or change the actions of one (Phase 5 task 52, D19). The referenced table
  // may be in any listed schema; columns pair up by position. Changing the actions is always
  // destructive (the key is dropped and recreated), and its body's `constraint_name` is the path.

  type Action = NonNullable<AddForeignKeyBody["on_delete"]>;
  const ACTIONS: readonly Action[] = [
    "NO ACTION",
    "RESTRICT",
    "CASCADE",
    "SET NULL",
    "SET DEFAULT",
  ];
  type Body = AddForeignKeyBody | AlterForeignKeyBody;

  let {
    editing,
    table,
    columns,
    existing = null,
  }: {
    editing: SchemaEditing;
    table: string;
    columns: readonly string[];
    /** The key whose actions change; `null` adds a new key. */
    existing?: (ForeignKeyInfo & { name: string }) | null;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(editing.input.workspaceId));
  const connectionId = $derived(editing.input.connection.id);
  // svelte-ignore state_referenced_locally
  let name = $state(existing?.name ?? "");
  // svelte-ignore state_referenced_locally
  let refSchema = $state(existing?.ref_schema ?? editing.input.schema);
  // svelte-ignore state_referenced_locally
  let refTable = $state(existing?.ref_table ?? "");
  // svelte-ignore state_referenced_locally
  let pairs = $state<{ column: string; ref: string }[]>(
    existing
      ? existing.columns.map((column, i) => ({ column, ref: existing.ref_columns[i] ?? "" }))
      : [{ column: "", ref: "" }]
  );
  // svelte-ignore state_referenced_locally
  let onDelete = $state<Action>(existing?.on_delete ?? "NO ACTION");
  // svelte-ignore state_referenced_locally
  let onUpdate = $state<Action>(existing?.on_update ?? "NO ACTION");

  const schemas = createQuery(() => ({
    queryKey: tablesKeys.schemas(scope, connectionId),
    queryFn: ({ signal }) => listSchemas(browserClient(scope), connectionId, signal),
    enabled: !existing,
  }));
  const tables = createQuery(() => ({
    queryKey: schemaKeys.tables(scope, connectionId, refSchema),
    queryFn: ({ signal }) =>
      listSchemaTables(browserClient(scope), connectionId, refSchema, signal),
    enabled: !existing,
  }));
  const referenced = createQuery(() => ({
    queryKey: tablesKeys.detail(scope, connectionId, refSchema, refTable),
    queryFn: ({ signal }) =>
      getTableDetail(browserClient(scope), connectionId, refSchema, refTable, signal),
    enabled: !existing && refTable !== "",
  }));
  const refColumns = $derived((referenced.data?.columns ?? []).map((c) => c.name));

  function draft(): Body {
    const base = {
      schema_name: editing.input.schema,
      table,
      columns: pairs.map((p) => p.column),
      ref_columns: pairs.map((p) => p.ref),
      ref_schema: refSchema,
      ref_table: refTable,
      on_delete: onDelete,
      on_update: onUpdate,
    };
    return existing
      ? { ...base, constraint_name: existing.name }
      : { ...base, name: name.trim() || `${table}_${pairs[0]?.column || "x"}_fkey` };
  }

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<Body>({
    securityChange: false,
    draft,
    send: (client, body, signal) => {
      const call = { client, connectionId: editing.input.connection.id, signal };
      const sent = { ...body, schema_name: editing.input.schema };
      return existing
        ? alterForeignKey(call, sent as AlterForeignKeyBody & typeof sent)
        : addForeignKey(call, sent as AddForeignKeyBody & typeof sent);
    },
  });

  function setPair(index: number, patch: Partial<{ column: string; ref: string }>) {
    pairs = pairs.map((p, i) => (i === index ? { ...p, ...patch } : p));
    flow.edit();
  }
</script>

{#snippet choice(
  label: string,
  inputId: string,
  value: string,
  options: readonly string[],
  onchange: (next: string) => void,
  disabled = false
)}
  <div class="grid gap-1">
    <Label for={inputId}>{label}</Label>
    <Select.Root type="single" {value} {disabled} onValueChange={(next) => next && onchange(next)}>
      <Select.Trigger id={inputId} class="font-mono">{value || "…"}</Select.Trigger>
      <Select.Content>
        {#each options as option (option)}<Select.Item value={option} label={option} />{/each}
      </Select.Content>
    </Select.Root>
  </div>
{/snippet}

<SchemaChangePanel
  {flow}
  title={existing
    ? m.schema_edit_change_foreign_key({ name: existing.name })
    : m.schema_edit_add_foreign_key()}
  target={`${editing.input.schema}.${table}${existing ? `.${existing.name}` : ""}`}
  fields={["name", "columns", "ref_table", "ref_columns"]}
  migrationHref={editing.migrationHref}
>
  <div class="grid gap-3" data-testid="foreign-key-form">
    {#if existing}
      <p class="text-xs text-text-secondary">{m.schema_edit_fk_change_destructive()}</p>
    {:else}
      <div class="grid gap-1">
        <Label for={`${id}-name`}>{m.schema_edit_constraint_name()}</Label>
        <Input
          id={`${id}-name`}
          maxlength={63}
          bind:value={() => name, (next) => ((name = next), flow.edit())}
        />
      </div>
      <div class="grid grid-cols-2 gap-2">
        {@render choice(
          m.schema_edit_fk_ref_schema(),
          `${id}-ref-schema`,
          refSchema,
          schemas.data?.schemas ?? [refSchema],
          (next) => {
            refSchema = next;
            refTable = "";
            flow.edit();
          }
        )}
        {@render choice(
          m.schema_edit_fk_ref_table(),
          `${id}-ref-table`,
          refTable,
          (tables.data?.tables ?? []).filter((t) => t.kind === "table").map((t) => t.name),
          (next) => {
            refTable = next;
            pairs = pairs.map((p) => ({ ...p, ref: "" }));
            flow.edit();
          }
        )}
      </div>
      <ReadStatus query={schemas} what={m.schema_read_schemas()} />
      <ReadStatus query={tables} what={m.schema_read_tables()} />
      <ReadStatus query={referenced} what={m.schema_read_ref_columns()} />
      {#each pairs as pair, index (index)}
        <div class="grid grid-cols-[1fr_1fr_auto] items-end gap-2" data-testid="fk-pair">
          {@render choice(
            m.schema_edit_fk_column(),
            `${id}-col-${index}`,
            pair.column,
            columns,
            (next) => setPair(index, { column: next })
          )}
          {@render choice(
            m.schema_edit_fk_ref_column(),
            `${id}-ref-${index}`,
            pair.ref,
            refColumns,
            (next) => setPair(index, { ref: next }),
            refTable === ""
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.schema_edit_fk_remove_pair()}
            disabled={pairs.length === 1}
            onclick={() => ((pairs = pairs.filter((_, i) => i !== index)), flow.edit())}
            ><XIcon aria-hidden="true" /></Button
          >
        </div>
      {/each}
      <Button
        variant="outline"
        size="sm"
        onclick={() => ((pairs = [...pairs, { column: "", ref: "" }]), flow.edit())}
        >{m.schema_edit_fk_add_pair()}</Button
      >
    {/if}
    <div class="grid grid-cols-2 gap-2">
      {@render choice(
        m.schema_edit_fk_on_delete(),
        `${id}-on-delete`,
        onDelete,
        ACTIONS,
        (next) => {
          onDelete = next as Action;
          flow.edit();
        }
      )}
      {@render choice(
        m.schema_edit_fk_on_update(),
        `${id}-on-update`,
        onUpdate,
        ACTIONS,
        (next) => {
          onUpdate = next as Action;
          flow.edit();
        }
      )}
    </div>
  </div>
</SchemaChangePanel>
