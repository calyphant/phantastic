<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    getTableDetail,
    listSchemas,
    listSchemaTables,
    workspace,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { tablesKeys } from "#lib/features/tables/keys.ts";
  import { m } from "#paraglide/messages.js";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";
  import type { FkAction, ForeignKeyDraft } from "./table-draft.ts";

  // One foreign key of a new table (Phase 5 task 65, D22): the referenced table from any listed
  // schema, columns paired by position, and the actions. It is sent in the create body's
  // `foreign_keys`, so the server orders it after the table it is part of.

  const ACTIONS: readonly FkAction[] = [
    "NO ACTION",
    "RESTRICT",
    "CASCADE",
    "SET NULL",
    "SET DEFAULT",
  ];

  let {
    fk = $bindable(),
    columns,
    workspaceId,
    connectionId,
    onedit,
    onremove,
  }: {
    fk: ForeignKeyDraft;
    /** The new table's own column names. */
    columns: readonly string[];
    workspaceId: string;
    connectionId: string;
    onedit: () => void;
    onremove: () => void;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const schemas = createQuery(() => ({
    queryKey: tablesKeys.schemas(scope, connectionId),
    queryFn: ({ signal }) => listSchemas(browserClient(scope), connectionId, signal),
  }));
  const tables = createQuery(() => ({
    queryKey: schemaKeys.tables(scope, connectionId, fk.refSchema),
    queryFn: ({ signal }) =>
      listSchemaTables(browserClient(scope), connectionId, fk.refSchema, signal),
  }));
  const referenced = createQuery(() => ({
    queryKey: tablesKeys.detail(scope, connectionId, fk.refSchema, fk.refTable),
    queryFn: ({ signal }) =>
      getTableDetail(browserClient(scope), connectionId, fk.refSchema, fk.refTable, signal),
    enabled: fk.refTable !== "",
  }));
  const refColumns = $derived((referenced.data?.columns ?? []).map((c) => c.name));

  function set(patch: Partial<ForeignKeyDraft>) {
    fk = { ...fk, ...patch };
    onedit();
  }
  function setPair(index: number, patch: Partial<{ column: string; ref: string }>) {
    set({ pairs: fk.pairs.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
  }
</script>

{#snippet choice(
  label: string,
  inputId: string,
  value: string,
  options: readonly string[],
  onchange: (next: string) => void
)}
  <div class="grid gap-1">
    <Label for={inputId}>{label}</Label>
    <Select.Root type="single" {value} onValueChange={(next) => next && onchange(next)}>
      <Select.Trigger id={inputId} class="font-mono">{value || "…"}</Select.Trigger>
      <Select.Content>
        {#each options as option (option)}<Select.Item value={option} label={option} />{/each}
      </Select.Content>
    </Select.Root>
  </div>
{/snippet}

<li class="grid gap-2 rounded-md border border-border p-3" data-testid="new-table-fk">
  <div class="flex items-end gap-2">
    <div class="grid flex-1 gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_constraint_name()}</Label>
      <Input
        id={`${id}-name`}
        class="font-mono"
        maxlength={63}
        value={fk.name}
        oninput={(e) => set({ name: e.currentTarget.value })}
      />
    </div>
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={m.new_table_remove_fk({ name: fk.name || "…" })}
      onclick={onremove}><XIcon aria-hidden="true" /></Button
    >
  </div>
  <div class="grid grid-cols-2 gap-2">
    {@render choice(
      m.schema_edit_fk_ref_schema(),
      `${id}-ref-schema`,
      fk.refSchema,
      schemas.data?.schemas ?? [fk.refSchema],
      (next) =>
        set({ refSchema: next, refTable: "", pairs: fk.pairs.map((p) => ({ ...p, ref: "" })) })
    )}
    {@render choice(
      m.schema_edit_fk_ref_table(),
      `${id}-ref-table`,
      fk.refTable,
      (tables.data?.tables ?? []).filter((t) => t.kind === "table").map((t) => t.name),
      (next) => set({ refTable: next, pairs: fk.pairs.map((p) => ({ ...p, ref: "" })) })
    )}
  </div>
  <ReadStatus query={schemas} what={m.schema_read_schemas()} />
  <ReadStatus query={tables} what={m.schema_read_tables()} />
  <ReadStatus query={referenced} what={m.schema_read_ref_columns()} />
  {#each fk.pairs as pair, index (index)}
    <div class="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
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
        (next) => setPair(index, { ref: next })
      )}
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={m.schema_edit_fk_remove_pair()}
        disabled={fk.pairs.length === 1}
        onclick={() => set({ pairs: fk.pairs.filter((_, i) => i !== index) })}
        ><XIcon aria-hidden="true" /></Button
      >
    </div>
  {/each}
  <Button
    size="xs"
    variant="outline"
    class="w-fit"
    onclick={() => set({ pairs: [...fk.pairs, { column: "", ref: "" }] })}
    >{m.schema_edit_fk_add_pair()}</Button
  >
  <div class="grid grid-cols-2 gap-2">
    {@render choice(m.schema_edit_fk_on_delete(), `${id}-on-delete`, fk.onDelete, ACTIONS, (next) =>
      set({ onDelete: next as FkAction })
    )}
    {@render choice(m.schema_edit_fk_on_update(), `${id}-on-update`, fk.onUpdate, ACTIONS, (next) =>
      set({ onUpdate: next as FkAction })
    )}
  </div>
</li>
