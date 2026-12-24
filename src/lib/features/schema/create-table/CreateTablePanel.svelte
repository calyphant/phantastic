<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { createQuery } from "@tanstack/svelte-query";
  import { goto } from "$app/navigation";
  import {
    browserClient,
    createTable,
    getIndexMethods,
    workspace,
    type CheckOperator,
    type CreateTableBody,
    type PolicyDefinition,
  } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { typeByName } from "#lib/domain/schema/column-types.ts";
  import { checkPolicy } from "#lib/domain/schema/policy-ast.ts";
  import SchemaChangePanel from "#lib/features/schema-change/SchemaChangePanel.svelte";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import ColumnTypePicker from "../columns/ColumnTypePicker.svelte";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import { installedExtensions } from "../installed.svelte.ts";
  import { schemaKeys } from "../keys.ts";
  import ReadStatus from "../ReadStatus.svelte";
  import { policyCapabilities } from "../policies/capabilities.svelte.ts";
  import PolicyForm from "../policies/PolicyForm.svelte";
  import ForeignKeyRow from "./ForeignKeyRow.svelte";
  import {
    checkTable,
    emptyTable,
    newColumn,
    nextKey,
    NO_VALUE,
    toCreateTableBody,
    type TableProblem,
  } from "./table-draft.ts";

  // New table (Phase 5 task 65, D22): one `POST /schema/{id}/tables` with every part, previewed
  // and sent through the flow once. There is no table limit to check first (question 50). A
  // table with row-level security on is security-sensitive, so the review rules decide what is
  // offered (D36). After it is applied, the panel goes to the new table's page.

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

  let { editing, onclose }: { editing: SchemaEditing; onclose: () => void } = $props();

  const id = $props.id();
  const scope = $derived(workspace(editing.input.workspaceId));
  const installed = installedExtensions(
    () => editing.input.workspaceId,
    () => editing.input.connection.id
  );
  const methods = createQuery(() => ({
    queryKey: schemaKeys.indexMethods(scope),
    queryFn: ({ signal }) => getIndexMethods(browserClient(scope), signal),
    staleTime: Infinity,
  }));
  const capabilities = policyCapabilities(() => scope);

  let draft = $state(emptyTable());
  const columnNames = $derived(draft.columns.map((c) => c.name.trim()).filter(Boolean));
  const problems = $derived(checkTable(draft));
  const policyProblems = $derived(
    capabilities.data
      ? draft.rls.policies.map((p) => checkPolicy(p, capabilities.data))
      : draft.rls.policies.map(() => [])
  );
  const incomplete = $derived(
    Object.keys(problems).length > 0 ||
      policyProblems.some((list) => list.length > 0) ||
      (draft.rls.policies.length > 0 && !capabilities.data)
  );

  // One flow for the panel's life: the editing context does not change while it is open.
  // svelte-ignore state_referenced_locally
  const flow = editing.flow<CreateTableBody>({
    securityChange: () => draft.rls.enabled,
    draft: () => toCreateTableBody($state.snapshot(draft) as typeof draft, editing.input.schema),
    send: (client, body, signal) =>
      createTable(
        { client, connectionId: editing.input.connection.id, signal },
        { ...body, schema_name: editing.input.schema }
      ),
    onSettled: (state) => {
      if (state.status !== "applied") return;
      onclose();
      const { workspaceId, connection, schema } = editing.input;
      const href = pathOf("/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]", {
        workspaceId,
        connectionId: connection.id,
        schema,
        table: draft.name.trim(),
      });
      // eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it
      void goto(href);
    },
  });
  const edit = () => flow.edit();

  const PROBLEM: Record<TableProblem, () => string> = {
    table_name: m.new_table_problem_table_name,
    no_columns: m.new_table_problem_no_columns,
    column_name: m.new_table_problem_column_name,
    column_repeated: m.new_table_problem_column_repeated,
    column_type: m.new_table_problem_column_type,
    foreign_key: m.new_table_problem_foreign_key,
    index: m.new_table_problem_index,
    unique: m.new_table_problem_unique,
    check: m.new_table_problem_check,
    policy_name: m.new_table_problem_policy_name,
  };
  const shown = $derived(
    (Object.keys(problems) as TableProblem[]).filter((p) => p !== "table_name" || draft.name !== "")
  );

  function toggle(list: string[], name: string, on: boolean): string[] {
    return on ? [...list, name] : list.filter((n) => n !== name);
  }
  const newPolicy = (): PolicyDefinition => ({
    name: "",
    command: "SELECT",
    mode: "PERMISSIVE",
    roles: [],
    using: null,
    with_check: null,
  });
</script>

{#snippet section(title: string, testid: string)}
  <h3 class="text-sm font-medium" data-testid={testid}>{title}</h3>
{/snippet}

{#snippet columnChecks(list: string[], onchange: (next: string[]) => void, prefix: string)}
  <fieldset class="flex flex-wrap gap-3">
    <legend class="sr-only">{m.schema_edit_index_columns()}</legend>
    {#each columnNames as column (column)}
      <div class="flex items-center gap-1.5">
        <Checkbox
          id={`${prefix}-${column}`}
          bind:checked={() => list.includes(column), (on) => onchange(toggle(list, column, on))}
        />
        <Label for={`${prefix}-${column}`} class="font-mono">{column}</Label>
      </div>
    {/each}
  </fieldset>
{/snippet}

<SchemaChangePanel
  {flow}
  title={m.new_table_title()}
  target={`${editing.input.schema}.${draft.name.trim() || "…"}`}
  fields={["table_name", "columns", "foreign_keys", "indexes", "rls"]}
  migrationHref={editing.migrationHref}
  extensionsHref={editing.extensionsHref}
  {incomplete}
>
  <div class="grid gap-5" data-testid="new-table-form">
    <div class="grid gap-1">
      <Label for={`${id}-name`}>{m.new_table_name()}</Label>
      <Input
        id={`${id}-name`}
        class="font-mono"
        maxlength={63}
        autocomplete="off"
        bind:value={() => draft.name, (next) => ((draft.name = next), edit())}
      />
      <span class="text-xs text-text-secondary">{m.new_table_name_hint()}</span>
    </div>

    <section class="grid gap-2" aria-label={m.new_table_columns()}>
      {@render section(m.new_table_columns(), "new-table-columns")}
      <ul class="grid gap-3">
        {#each draft.columns as column, index (column.key)}
          {@const smart = typeByName(column.type.name)?.smart_defaults ?? []}
          <li class="grid gap-2 rounded-md border border-border p-3" data-testid="new-table-column">
            <div class="flex items-end gap-2">
              <div class="grid flex-1 gap-1">
                <Label for={`${id}-col-${column.key}`}>{m.schema_edit_column_name()}</Label>
                <Input
                  id={`${id}-col-${column.key}`}
                  class="font-mono"
                  maxlength={63}
                  autocomplete="off"
                  bind:value={() => column.name, (next) => ((column.name = next), edit())}
                />
              </div>
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={draft.columns.length === 1}
                aria-label={m.new_table_remove_column({ name: column.name || String(index + 1) })}
                onclick={() => {
                  draft.columns = draft.columns.filter((c) => c.key !== column.key);
                  edit();
                }}><XIcon aria-hidden="true" /></Button
              >
            </div>
            <ColumnTypePicker
              id={`${id}-type-${column.key}`}
              bind:value={column.type}
              installed={installed.current}
              extensionsHref={editing.extensionsHref}
              onchange={edit}
            />
            <div class="flex flex-wrap gap-4">
              <div class="flex items-center gap-1.5">
                <Checkbox
                  id={`${id}-pk-${column.key}`}
                  bind:checked={() => column.primaryKey, (on) => ((column.primaryKey = on), edit())}
                />
                <Label for={`${id}-pk-${column.key}`}>{m.new_table_primary_key()}</Label>
              </div>
              <div class="flex items-center gap-1.5">
                <Checkbox
                  id={`${id}-null-${column.key}`}
                  disabled={column.primaryKey}
                  bind:checked={
                    () => column.nullable && !column.primaryKey,
                    (on) => ((column.nullable = on), edit())
                  }
                />
                <Label for={`${id}-null-${column.key}`}>{m.schema_edit_nullable()}</Label>
              </div>
              <div class="flex items-center gap-1.5">
                <Checkbox
                  id={`${id}-unique-${column.key}`}
                  bind:checked={() => column.unique, (on) => ((column.unique = on), edit())}
                />
                <Label for={`${id}-unique-${column.key}`}>{m.schema_edit_unique()}</Label>
              </div>
            </div>
            <div class="grid gap-1">
              <Label for={`${id}-default-${column.key}`}>{m.schema_edit_default()}</Label>
              <Input
                id={`${id}-default-${column.key}`}
                class="font-mono"
                bind:value={() => column.default, (next) => ((column.default = next), edit())}
              />
              {#if smart.length > 0}
                <div class="flex flex-wrap items-center gap-1">
                  <span class="text-xs text-text-secondary">{m.schema_edit_smart_default()}:</span>
                  {#each smart as pick (pick.value)}
                    <button
                      type="button"
                      class="rounded border border-border px-1.5 text-xs hover:bg-muted"
                      aria-pressed={column.default === pick.value}
                      onclick={() => ((column.default = pick.value), edit())}>{pick.label}</button
                    >
                  {/each}
                </div>
              {/if}
            </div>
            <div class="grid gap-1">
              <Label for={`${id}-comment-${column.key}`}>{m.schema_edit_comment()}</Label>
              <Input
                id={`${id}-comment-${column.key}`}
                bind:value={() => column.comment, (next) => ((column.comment = next), edit())}
              />
            </div>
          </li>
        {/each}
      </ul>
      <Button
        size="sm"
        variant="outline"
        class="w-fit"
        onclick={() => {
          draft.columns = [...draft.columns, newColumn()];
          edit();
        }}
        data-testid="new-table-add-column">{m.schema_edit_add_column()}</Button
      >
    </section>

    <section class="grid gap-2" aria-label={m.new_table_foreign_keys()}>
      {@render section(m.new_table_foreign_keys(), "new-table-fks")}
      {#if draft.foreignKeys.length > 0}
        <ul class="grid gap-3">
          {#each draft.foreignKeys as fk, index (fk.key)}
            <ForeignKeyRow
              bind:fk={draft.foreignKeys[index]}
              columns={columnNames}
              workspaceId={editing.input.workspaceId}
              connectionId={editing.input.connection.id}
              onedit={edit}
              onremove={() => {
                draft.foreignKeys = draft.foreignKeys.filter((f) => f.key !== fk.key);
                edit();
              }}
            />
          {/each}
        </ul>
      {/if}
      <Button
        size="sm"
        variant="outline"
        class="w-fit"
        onclick={() => {
          draft.foreignKeys = [
            ...draft.foreignKeys,
            {
              key: nextKey(),
              name: "",
              refSchema: editing.input.schema,
              refTable: "",
              pairs: [{ column: "", ref: "" }],
              onDelete: "NO ACTION",
              onUpdate: "NO ACTION",
            },
          ];
          edit();
        }}>{m.schema_edit_add_foreign_key()}</Button
      >
    </section>

    <section class="grid gap-2" aria-label={m.new_table_indexes()}>
      {@render section(m.new_table_indexes(), "new-table-indexes")}
      {#if draft.indexes.length > 0}
        <ReadStatus query={methods} what={m.schema_read_index_methods()} />
      {/if}
      {#each draft.indexes as index (index.key)}
        <div class="grid gap-2 rounded-md border border-border p-3" data-testid="new-table-index">
          <div class="flex items-end gap-2">
            <div class="grid flex-1 gap-1">
              <Label for={`${id}-idx-${index.key}`}>{m.schema_edit_index_name()}</Label>
              <Input
                id={`${id}-idx-${index.key}`}
                class="font-mono"
                maxlength={63}
                bind:value={() => index.name, (next) => ((index.name = next), edit())}
              />
            </div>
            <div class="grid gap-1">
              <Label for={`${id}-idx-method-${index.key}`}>{m.schema_edit_index_method()}</Label>
              <Select.Root
                type="single"
                value={index.method}
                onValueChange={(next) => next && ((index.method = next), edit())}
              >
                <Select.Trigger id={`${id}-idx-method-${index.key}`} class="font-mono"
                  >{index.method}</Select.Trigger
                >
                <Select.Content>
                  {#each methods.data?.index_methods ?? [] as option (option.method)}
                    {@const needs = option.requires_extension}
                    <Select.Item
                      value={option.method}
                      label={option.method}
                      disabled={!!needs &&
                        installed.current !== null &&
                        !installed.current.has(needs)}
                    />
                  {/each}
                </Select.Content>
              </Select.Root>
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={m.new_table_remove_index({ name: index.name || "…" })}
              onclick={() => {
                draft.indexes = draft.indexes.filter((i) => i.key !== index.key);
                edit();
              }}><XIcon aria-hidden="true" /></Button
            >
          </div>
          {@render columnChecks(
            index.columns,
            (next) => ((index.columns = next), edit()),
            `${id}-idx-${index.key}-col`
          )}
          <div class="flex items-center gap-1.5">
            <Checkbox
              id={`${id}-idx-unique-${index.key}`}
              bind:checked={() => index.unique, (on) => ((index.unique = on), edit())}
            />
            <Label for={`${id}-idx-unique-${index.key}`}>{m.schema_edit_index_unique()}</Label>
          </div>
          <div class="grid gap-1">
            <Label for={`${id}-idx-pred-${index.key}`}>{m.schema_edit_index_predicate()}</Label>
            <Input
              id={`${id}-idx-pred-${index.key}`}
              class="font-mono"
              bind:value={() => index.predicate, (next) => ((index.predicate = next), edit())}
            />
          </div>
        </div>
      {/each}
      <Button
        size="sm"
        variant="outline"
        class="w-fit"
        onclick={() => {
          draft.indexes = [
            ...draft.indexes,
            {
              key: nextKey(),
              name: "",
              columns: [],
              method: "btree",
              unique: false,
              predicate: "",
            },
          ];
          edit();
        }}>{m.schema_edit_add_index()}</Button
      >
    </section>

    <section class="grid gap-2" aria-label={m.new_table_constraints()}>
      {@render section(m.new_table_constraints(), "new-table-constraints")}
      {#each draft.uniques as unique (unique.key)}
        <div class="grid gap-2 rounded-md border border-border p-3" data-testid="new-table-unique">
          <div class="flex items-end gap-2">
            <div class="grid flex-1 gap-1">
              <Label for={`${id}-uq-${unique.key}`} class="flex items-center gap-2"
                ><span>{m.schema_edit_constraint_unique()}</span>
                <span class="text-text-secondary">{m.schema_edit_constraint_name()}</span></Label
              >
              <Input
                id={`${id}-uq-${unique.key}`}
                class="font-mono"
                maxlength={63}
                bind:value={() => unique.name, (next) => ((unique.name = next), edit())}
              />
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={m.new_table_remove_constraint({ name: unique.name || "…" })}
              onclick={() => {
                draft.uniques = draft.uniques.filter((u) => u.key !== unique.key);
                edit();
              }}><XIcon aria-hidden="true" /></Button
            >
          </div>
          {@render columnChecks(
            unique.columns,
            (next) => ((unique.columns = next), edit()),
            `${id}-uq-${unique.key}-col`
          )}
        </div>
      {/each}
      {#each draft.checks as check (check.key)}
        <div class="grid gap-2 rounded-md border border-border p-3" data-testid="new-table-check">
          <div class="flex items-end gap-2">
            <div class="grid flex-1 gap-1">
              <Label for={`${id}-ck-${check.key}`} class="flex items-center gap-2"
                ><span>{m.schema_edit_constraint_check()}</span>
                <span class="text-text-secondary">{m.schema_edit_constraint_name()}</span></Label
              >
              <Input
                id={`${id}-ck-${check.key}`}
                class="font-mono"
                maxlength={63}
                bind:value={() => check.name, (next) => ((check.name = next), edit())}
              />
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={m.new_table_remove_constraint({ name: check.name || "…" })}
              onclick={() => {
                draft.checks = draft.checks.filter((c) => c.key !== check.key);
                edit();
              }}><XIcon aria-hidden="true" /></Button
            >
          </div>
          <div class="grid grid-cols-3 gap-2">
            <div class="grid gap-1">
              <Label for={`${id}-ck-col-${check.key}`}>{m.schema_edit_check_column()}</Label>
              <Select.Root
                type="single"
                value={check.column}
                onValueChange={(next) => ((check.column = next), edit())}
              >
                <Select.Trigger id={`${id}-ck-col-${check.key}`} class="font-mono"
                  >{check.column || "…"}</Select.Trigger
                >
                <Select.Content>
                  {#each columnNames as column (column)}<Select.Item
                      value={column}
                      label={column}
                    />{/each}
                </Select.Content>
              </Select.Root>
            </div>
            <div class="grid gap-1">
              <Label for={`${id}-ck-op-${check.key}`}>{m.schema_edit_check_operator()}</Label>
              <Select.Root
                type="single"
                value={check.operator}
                onValueChange={(next) => ((check.operator = next as CheckOperator), edit())}
              >
                <Select.Trigger id={`${id}-ck-op-${check.key}`} class="font-mono"
                  >{check.operator}</Select.Trigger
                >
                <Select.Content>
                  {#each OPERATORS as op (op)}<Select.Item value={op} label={op} />{/each}
                </Select.Content>
              </Select.Root>
            </div>
            {#if !NO_VALUE.has(check.operator)}
              <div class="grid gap-1">
                <Label for={`${id}-ck-val-${check.key}`}>{m.schema_edit_check_value()}</Label>
                <Input
                  id={`${id}-ck-val-${check.key}`}
                  class="font-mono"
                  bind:value={() => check.value, (next) => ((check.value = next), edit())}
                />
              </div>
            {/if}
          </div>
        </div>
      {/each}
      <div class="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onclick={() => {
            draft.uniques = [...draft.uniques, { key: nextKey(), name: "", columns: [] }];
            edit();
          }}>{m.new_table_add_unique()}</Button
        >
        <Button
          size="sm"
          variant="outline"
          onclick={() => {
            draft.checks = [
              ...draft.checks,
              { key: nextKey(), name: "", column: "", operator: ">=", value: "" },
            ];
            edit();
          }}>{m.new_table_add_check()}</Button
        >
      </div>
    </section>

    <section class="grid gap-2" aria-label={m.table_page_rls_heading()}>
      {@render section(m.table_page_rls_heading(), "new-table-rls")}
      <div class="flex items-center gap-1.5">
        <Checkbox
          id={`${id}-rls`}
          bind:checked={
            () => draft.rls.enabled,
            (on) => {
              draft.rls = on
                ? { ...draft.rls, enabled: true }
                : { enabled: false, forced: false, policies: [] };
              edit();
            }
          }
        />
        <Label for={`${id}-rls`}>{m.new_table_rls_enable()}</Label>
      </div>
      {#if draft.rls.enabled}
        <p class="text-xs text-text-secondary">{m.new_table_rls_review()}</p>
        <div class="flex items-center gap-1.5">
          <Checkbox
            id={`${id}-rls-force`}
            bind:checked={() => draft.rls.forced, (on) => ((draft.rls.forced = on), edit())}
          />
          <Label for={`${id}-rls-force`}>{m.schema_edit_rls_force()}</Label>
        </div>
        {#if capabilities.data}
          {@const data = capabilities.data}
          {#each draft.rls.policies as policy, index (index)}
            <div
              class="grid gap-2 rounded-md border border-border p-3"
              data-testid="new-table-policy"
            >
              <div class="flex justify-end">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={m.new_table_remove_policy({ name: policy.name || "…" })}
                  onclick={() => {
                    draft.rls.policies = draft.rls.policies.filter((_, i) => i !== index);
                    edit();
                  }}><XIcon aria-hidden="true" /></Button
                >
              </div>
              <PolicyForm
                value={policy}
                onchange={(next) => {
                  draft.rls.policies[index] = next;
                  edit();
                }}
                columns={columnNames}
                capabilities={data}
                problems={policyProblems[index] ?? []}
                workspaceId={editing.input.workspaceId}
                connectionId={editing.input.connection.id}
              />
            </div>
          {/each}
          <Button
            size="sm"
            variant="outline"
            class="w-fit"
            onclick={() => {
              draft.rls.policies = [...draft.rls.policies, newPolicy()];
              edit();
            }}
            data-testid="new-table-add-policy">{m.policy_create()}</Button
          >
        {:else if capabilities.isError}
          <p class="text-sm text-destructive">{m.new_table_policies_unavailable()}</p>
        {/if}
      {/if}
    </section>

    {#if shown.length > 0}
      <ul class="grid gap-1" data-testid="new-table-problems" aria-live="polite">
        {#each shown as problem (problem)}
          <li class="text-xs text-destructive">{PROBLEM[problem]()}</li>
        {/each}
      </ul>
    {/if}
  </div>
</SchemaChangePanel>
