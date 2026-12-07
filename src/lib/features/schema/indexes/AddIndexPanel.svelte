<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import {
    browserClient,
    createIndex,
    getIndexMethods,
    workspace,
    type CreateIndexBody,
    type IndexDefinition,
  } from "#lib/api/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { m } from "#paraglide/messages.js";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";

  // Add an index (Phase 5 task 46, D17). Methods come from `GET /schema/index-methods`, read once
  // per session; one whose extension is not installed is disabled. Its `with_options` name the
  // flat `index` fields to show. "Build without locking writes" sets only the body's top-level
  // `concurrently`; the server sends such a build to the background itself.

  type VectorOption = "vector_lists" | "vector_m" | "vector_ef_construction";

  let {
    editing,
    table,
    columns,
    initial = [],
    installed = null,
  }: {
    editing: SchemaEditing;
    table: string;
    columns: readonly string[];
    /** Columns chosen on open, such as the grid's "Add index" on one column (D16). */
    initial?: readonly string[];
    installed?: ReadonlySet<string> | null;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(editing.input.workspaceId));
  const methods = createQuery(() => ({
    queryKey: schemaKeys.indexMethods(scope),
    queryFn: ({ signal }) => getIndexMethods(browserClient(scope), signal),
    staleTime: Infinity,
  }));

  // svelte-ignore state_referenced_locally
  let chosen = $state<string[]>([...initial]);
  let name = $state("");
  let method = $state("btree");
  let unique = $state(false);
  let predicate = $state("");
  let concurrently = $state(false);
  let options = $state<Partial<Record<VectorOption, number>>>({});

  const entry = $derived(methods.data?.index_methods.find((e) => e.method === method));
  const withOptions = $derived((entry?.with_options ?? []) as VectorOption[]);
  const missing = (extension: string | null | undefined) =>
    !!extension && installed !== null && !installed.has(extension);

  function index(): IndexDefinition {
    const out: IndexDefinition = {
      name: name.trim() || `${table}_${chosen.join("_")}_idx`,
      columns: chosen,
      method,
      unique,
      predicate: predicate.trim() || null,
    };
    for (const option of withOptions) {
      const value = options[option];
      if (value) out[option] = value;
    }
    return out;
  }

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<CreateIndexBody>({
    securityChange: false,
    draft: () => ({
      schema_name: editing.input.schema,
      table_name: table,
      concurrently,
      index: index(),
    }),
    send: (client, body, signal) =>
      createIndex(
        { client, connectionId: editing.input.connection.id, signal },
        {
          ...body,
          schema_name: editing.input.schema,
        }
      ),
  });

  function toggle(column: string, on: boolean) {
    chosen = on ? [...chosen, column] : chosen.filter((c) => c !== column);
    flow.edit();
  }

  const OPTION_LABEL: Record<VectorOption, () => string> = {
    vector_lists: m.schema_edit_index_vector_lists,
    vector_m: m.schema_edit_index_vector_m,
    vector_ef_construction: m.schema_edit_index_vector_ef_construction,
  };
</script>

<SchemaChangePanel
  {flow}
  title={m.schema_edit_add_index()}
  target={`${editing.input.schema}.${table}`}
  fields={["index.name", "index.columns", "index.predicate"]}
  migrationHref={editing.migrationHref}
  extensionsHref={editing.extensionsHref}
>
  <div class="grid gap-3" data-testid="add-index-form">
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.schema_edit_index_name()}</Label>
      <Input
        id={`${id}-name`}
        maxlength={63}
        placeholder={`${table}_${chosen.join("_") || "…"}_idx`}
        bind:value={() => name, (next) => ((name = next), flow.edit())}
      />
    </div>
    <fieldset class="grid gap-1">
      <legend class="mb-1 text-sm font-medium">{m.schema_edit_index_columns()}</legend>
      {#each columns as column (column)}
        <div class="flex items-center gap-2">
          <Checkbox
            id={`${id}-col-${column}`}
            bind:checked={() => chosen.includes(column), (on) => toggle(column, on)}
          />
          <Label for={`${id}-col-${column}`} class="font-mono">{column}</Label>
          {#if chosen.includes(column)}
            <span class="text-xs text-text-secondary">{chosen.indexOf(column) + 1}</span>
          {/if}
        </div>
      {/each}
      {#if chosen.length === 0}
        <span class="text-xs text-text-secondary">{m.schema_edit_choose_columns()}</span>
      {/if}
    </fieldset>
    <div class="grid gap-1">
      <Label for={`${id}-method`}>{m.schema_edit_index_method()}</Label>
      <Select.Root
        type="single"
        value={method}
        onValueChange={(next) => {
          if (next) {
            method = next;
            options = {};
            flow.edit();
          }
        }}
      >
        <Select.Trigger id={`${id}-method`} data-testid="index-method">{method}</Select.Trigger>
        <Select.Content>
          {#each methods.data?.index_methods ?? [] as option (option.method)}
            <Select.Item
              value={option.method}
              label={option.method}
              disabled={missing(option.requires_extension)}
            >
              <span class="grid">
                <span class="font-mono">{option.method}</span>
                <span class="text-xs text-text-secondary">
                  {missing(option.requires_extension)
                    ? m.schema_edit_index_method_needs({
                        extension: option.requires_extension ?? "",
                      })
                    : option.description}
                </span>
              </span>
            </Select.Item>
          {/each}
        </Select.Content>
      </Select.Root>
      <ReadStatus query={methods} what={m.schema_read_index_methods()} />
    </div>
    {#each withOptions as option (option)}
      <div class="grid gap-1">
        <Label for={`${id}-${option}`}>{OPTION_LABEL[option]()}</Label>
        <Input
          id={`${id}-${option}`}
          type="number"
          min="1"
          value={options[option] ?? ""}
          oninput={(e) => {
            const n = Number.parseInt(e.currentTarget.value, 10);
            options = { ...options, [option]: Number.isFinite(n) && n > 0 ? n : undefined };
            flow.edit();
          }}
        />
      </div>
    {/each}
    <div class="flex items-center gap-2">
      <Checkbox
        id={`${id}-unique`}
        bind:checked={() => unique, (next) => ((unique = next), flow.edit())}
      />
      <Label for={`${id}-unique`}>{m.schema_edit_index_unique()}</Label>
    </div>
    <div class="grid gap-1">
      <Label for={`${id}-predicate`}>{m.schema_edit_index_predicate()}</Label>
      <Input
        id={`${id}-predicate`}
        class="font-mono"
        aria-describedby={`${id}-predicate-hint`}
        bind:value={() => predicate, (next) => ((predicate = next), flow.edit())}
      />
      <span id={`${id}-predicate-hint`} class="text-xs text-text-secondary"
        >{m.schema_edit_index_predicate_hint()}</span
      >
    </div>
    <div class="flex items-start gap-2">
      <Checkbox
        id={`${id}-concurrently`}
        bind:checked={() => concurrently, (next) => ((concurrently = next), flow.edit())}
      />
      <div class="grid gap-0.5">
        <Label for={`${id}-concurrently`}>{m.schema_edit_index_concurrently()}</Label>
        <span class="text-xs text-text-secondary">{m.schema_edit_index_concurrently_hint()}</span>
      </div>
    </div>
  </div>
</SchemaChangePanel>
