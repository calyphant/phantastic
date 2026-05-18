<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/[tableName]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import {
    createCalyphantApi,
    schemaEpochFieldsFromResponse,
    staleSchemaResponseFromFailure,
  } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type { SchemaEpochsResponse, SchemaTableDetails, SchemaColumn } from "$lib/api";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const tableName = $derived($page.params.tableName);

  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  let table = $state<SchemaTableDetails | null>(null);
  let schemaEpochs = $state<SchemaEpochsResponse | null>(null);
  let loading = $state(true);
  let activeTab = $state<"columns" | "indexes" | "fk" | "constraints" | "view_def">("columns");

  // Edit / DDL state
  let showAddColumn = $state(false);
  let showSetComment = $state(false);
  let newComment = $state("");
  let savingComment = $state(false);
  let renaming = $state(false);
  let newName = $state("");
  let showRename = $state(false);
  let confirmDrop = $state(false);
  let dropping = $state(false);
  let confirmDropText = $state("");

  // Add-column form state
  let newColName = $state("");
  let newColType = $state("text");
  let newColNullable = $state(true);
  let newColDefault = $state("");
  let addingColumn = $state(false);

  function scopedToast(
    status: number | undefined,
    fallbackTitle: string,
    fallbackMessage?: string
  ) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  function colTypeLabel(col: SchemaColumn): string {
    return col.is_array ? col.data_type + "[]" : col.data_type;
  }

  function currentEpochFields() {
    return schemaEpochFieldsFromResponse(schemaEpochs, tableName, table?.schema ?? "public");
  }

  function handleStaleSchema(
    result: Parameters<typeof staleSchemaResponseFromFailure>[0]
  ): boolean {
    const stale = staleSchemaResponseFromFailure(result);
    if (!stale) return false;
    toast.warning(
      "Schema refresh needed",
      stale.message ?? "Refresh the table schema and try again."
    );
    load();
    return true;
  }

  async function loadSchemaEpochs() {
    if (!connId || !tableName) return;
    const result = await api.engine.schema.schemaEpochs(connId, {
      schema_name: table?.schema ?? "public",
      table_name: tableName,
      object_type: "table",
      object_name: tableName,
    });
    if (result.ok) schemaEpochs = result.data;
  }

  async function addColumn() {
    if (!connId || !tableName || !newColName.trim()) return;
    addingColumn = true;
    try {
      const result = await api.engine.schema.addColumn(connId, {
        table_name: tableName,
        schema_name: "public",
        column: {
          name: newColName.trim(),
          data_type: newColType,
          nullable: newColNullable,
          default: newColDefault.trim() || null,
        },
        ...currentEpochFields(),
      });
      if (result.ok) {
        toast.success(`Column "${newColName.trim()}" added`);
        showAddColumn = false;
        newColName = "";
        newColType = "text";
        newColNullable = true;
        newColDefault = "";
        await load();
      } else if (!handleStaleSchema(result)) {
        scopedToast(result.meta.status, "Couldn't add column", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      addingColumn = false;
    }
  }

  async function load() {
    if (!connId || !tableName) return;
    loading = true;
    try {
      const result = await api.engine.schema.table(connId, tableName, "public");
      if (result.ok) {
        table = result.data;
        newComment = result.data.comment ?? "";
        newName = result.data.name;
        if (result.data.schema_epochs) schemaEpochs = result.data.schema_epochs;
        else if (result.data.schema_epoch != null || result.data.object_schema_epochs) {
          schemaEpochs = {
            schema_name: result.data.schema,
            table_name: result.data.name,
            schema_epoch: result.data.schema_epoch ?? 0,
            object_schema_epochs: result.data.object_schema_epochs ?? [],
          };
        }
        await loadSchemaEpochs();
      } else {
        scopedToast(result.meta.status, "Couldn't load table details", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      loading = false;
    }
  }

  async function saveComment() {
    if (!connId || !tableName) return;
    savingComment = true;
    try {
      const result = await api.engine.schema.setTableComment(connId, tableName, {
        comment: newComment.trim() || null,
        schema_name: "public",
        ...currentEpochFields(),
      });
      if (result.ok) {
        toast.success("Comment updated");
        showSetComment = false;
        await load();
      } else if (!handleStaleSchema(result)) {
        scopedToast(result.meta.status, "Couldn't save comment", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingComment = false;
    }
  }

  async function renameTable() {
    if (!connId || !tableName) return;
    if (!newName.trim() || newName === tableName) {
      showRename = false;
      return;
    }
    renaming = true;
    try {
      const result = await api.engine.schema.renameTable(connId, tableName, {
        new_name: newName.trim(),
        schema_name: "public",
        ...currentEpochFields(),
      });
      if (result.ok) {
        toast.success("Table renamed");
        goto(`/w/${slug}/connections/${connId}/schema/${newName.trim()}`);
      } else if (!handleStaleSchema(result)) {
        scopedToast(result.meta.status, "Couldn't rename table", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      renaming = false;
    }
  }

  async function dropTable() {
    if (!connId || !tableName || confirmDropText !== tableName) return;
    dropping = true;
    try {
      const result = await api.engine.schema.dropTable(connId, tableName, {
        schema_name: "public",
        confirmed: false,
        ...currentEpochFields(),
      });
      if (result.ok && result.data.requires_confirmation && result.data.confirm_token) {
        const confirm2 = await api.engine.schema.dropTable(connId, tableName, {
          schema_name: "public",
          confirmed: true,
          confirm_token: result.data.confirm_token,
          ...currentEpochFields(),
        });
        if (confirm2.ok) {
          toast.success("Table dropped");
          goto(`/w/${slug}/connections/${connId}/schema`);
        } else {
          scopedToast(confirm2.meta.status, "Drop failed", confirm2.error.error ?? "");
        }
      } else if (result.ok) {
        toast.success("Table dropped");
        goto(`/w/${slug}/connections/${connId}/schema`);
      } else if (!handleStaleSchema(result)) {
        scopedToast(result.meta.status, "Couldn't drop table", result.error.error ?? "");
      }
    } catch {
      toast.error("Network error");
    } finally {
      dropping = false;
    }
  }

  function typeColor(t: string): string {
    if (
      t.includes("int") ||
      t.includes("serial") ||
      t.includes("numeric") ||
      t.includes("float") ||
      t.includes("decimal")
    )
      return "var(--info)";
    if (t.includes("bool")) return "var(--success)";
    if (t.includes("timestamp") || t.includes("date") || t.includes("time"))
      return "var(--warning)";
    if (t.includes("json") || t.includes("array") || t === "ARRAY") return "var(--pulse)";
    if (t.includes("uuid")) return "var(--dv-relation)";
    if (t.includes("vector")) return "var(--dv-index)";
    return "var(--dv-column)";
  }

  function fmtDefault(val: string | null): string {
    if (!val) return "—";
    if (val.length > 32) return val.slice(0, 32) + "…";
    return val;
  }

  const pkCols = $derived(table?.primary_key ?? []);

  const tabs = $derived(() => {
    if (!table) return [];
    const t = [];
    t.push({ id: "columns", label: "Columns", count: table.columns.length });
    t.push({ id: "indexes", label: "Indexes", count: table.indexes.length });
    t.push({ id: "fk", label: "Foreign Keys", count: table.foreign_keys.length });
    const checkCount = table.check_constraints.length + table.unique_constraints.length;
    t.push({ id: "constraints", label: "Constraints", count: checkCount });
    if (table.view_definition) t.push({ id: "view_def", label: "View SQL", count: 0 });
    return t;
  });

  onMount(load);
</script>

<svelte:head>
  <title>{tableName} — Schema — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="table-detail-page">
  <!-- Breadcrumb + header -->
  <div class="detail-header">
    <div class="breadcrumb">
      <a href="/w/{slug}/connections/{connId}/schema" class="bc-link">Schema</a>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
        ><path
          d="M4 2l4 4-4 4"
          stroke="currentColor"
          stroke-width="1.2"
          stroke-linecap="round"
          stroke-linejoin="round"
        /></svg
      >
      <span class="bc-current">{tableName}</span>
    </div>

    <div class="detail-header__top">
      <div class="detail-title-row">
        <div class="table-kind-icon">
          {#if table?.kind === "view"}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
              ><path
                d="M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z"
                stroke="var(--dv-column)"
                stroke-width="1.3"
              /><circle cx="8" cy="8" r="2" stroke="var(--dv-column)" stroke-width="1.3" /></svg
            >
          {:else}
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
              ><rect
                x="1"
                y="1"
                width="14"
                height="14"
                rx="2"
                stroke="var(--dv-table)"
                stroke-width="1.3"
              /><path d="M1 6h14M6 6v9" stroke="var(--dv-table)" stroke-width="1.3" /></svg
            >
          {/if}
        </div>
        <div>
          {#if showRename && !isReadOnly}
            <div class="rename-wrap">
              <input
                type="text"
                bind:value={newName}
                class="rename-input"
                onkeydown={(e) => {
                  if (e.key === "Enter") renameTable();
                  if (e.key === "Escape") {
                    showRename = false;
                    newName = tableName ?? "";
                  }
                }}
              />
              <button class="btn-sm-brand" onclick={renameTable} disabled={renaming}
                >{renaming ? "Renaming…" : "Save"}</button
              >
              <button
                class="btn-sm-ghost"
                onclick={() => {
                  showRename = false;
                  newName = tableName ?? "";
                }}>Cancel</button
              >
            </div>
          {:else}
            <div class="title-name-row">
              <h1 class="detail-title">{table?.name ?? tableName}</h1>
              {#if !isReadOnly}
                <button
                  class="icon-edit-btn"
                  onclick={() => (showRename = true)}
                  title="Rename table"
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                    ><path
                      d="M8.5 1.5L10.5 3.5 3.5 10.5H1.5v-2L8.5 1.5z"
                      stroke="currentColor"
                      stroke-width="1"
                    /></svg
                  >
                </button>
              {/if}
            </div>
          {/if}
          {#if loading}
            <p class="detail-meta">Loading…</p>
          {:else if table}
            <p class="detail-meta">
              <span
                class="meta-chip meta-chip--kind"
                style="color: {table.kind === 'view' ? 'var(--dv-column)' : 'var(--dv-table)'}"
              >
                {table.kind === "materialized_view"
                  ? "Materialized View"
                  : table.kind === "view"
                    ? "View"
                    : "Table"}
              </span>
              {#if table.kind !== "view"}
                <span class="sep">·</span>
                <span class="meta-mono">~{table.row_count_estimate.toLocaleString()} rows</span>
              {/if}
              {#if pkCols.length > 0}
                <span class="sep">·</span>
                <span class="meta-mono">PK: {pkCols.join(", ")}</span>
              {/if}
            </p>
          {/if}
        </div>
      </div>

      <div class="detail-actions">
        {#if !isReadOnly}
          <button
            class="action-btn"
            onclick={() => (showSetComment = !showSetComment)}
            title="Set table comment"
          >
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
              ><path
                d="M2 2h9a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H5L2 12V3a1 1 0 0 1 1-1z"
                stroke="currentColor"
                stroke-width="1.1"
              /></svg
            >
            Comment
          </button>
          <a
            href="/w/{slug}/connections/{connId}/schema/{tableName}/edit"
            class="action-btn"
            style="display:none">Edit</a
          >
        {/if}
        <a href="/w/{slug}/connections/{connId}/queries" class="action-btn action-btn--brand">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
            ><path
              d="M2 3.5h9M2 6.5h6M2 9.5h4"
              stroke="currentColor"
              stroke-width="1.1"
              stroke-linecap="round"
            /></svg
          >
          Query
        </a>
        {#if !isReadOnly}
          <button
            class="action-btn action-btn--danger"
            onclick={() => (confirmDrop = !confirmDrop)}
          >
            <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
              ><path
                d="M2 4h9l-1 7H3L2 4z"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linecap="round"
                stroke-linejoin="round"
              /><path
                d="M1 4h11M5 4V2h3v2"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linecap="round"
              /></svg
            >
            Drop
          </button>
        {/if}
      </div>
    </div>

    <!-- Comment edit -->
    {#if showSetComment}
      <div class="comment-box">
        <textarea
          bind:value={newComment}
          class="comment-input"
          placeholder="Add a description for this table…"
          rows="2"
        ></textarea>
        <div class="comment-actions">
          <button class="btn-sm-brand" onclick={saveComment} disabled={savingComment}
            >{savingComment ? "Saving…" : "Save comment"}</button
          >
          <button class="btn-sm-ghost" onclick={() => (showSetComment = false)}>Cancel</button>
        </div>
      </div>
    {:else if table?.comment}
      <p class="table-comment-display">{table.comment}</p>
    {/if}

    <!-- Drop confirm -->
    {#if confirmDrop}
      <div class="drop-confirm">
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <path
            d="M7.5 2L1.5 12.5h12L7.5 2z"
            stroke="var(--error)"
            stroke-width="1.2"
            stroke-linejoin="round"
          />
          <path
            d="M7.5 6v3.5M7.5 11v.5"
            stroke="var(--error)"
            stroke-width="1.3"
            stroke-linecap="round"
          />
        </svg>
        <div class="drop-confirm__body">
          <p>
            Type <strong>{tableName}</strong> to confirm dropping this table. This is irreversible.
          </p>
          <div class="drop-confirm__row">
            <input
              type="text"
              bind:value={confirmDropText}
              placeholder={tableName}
              class="drop-input"
            />
            <button
              class="btn-danger-sm"
              onclick={dropTable}
              disabled={confirmDropText !== tableName || dropping}
            >
              {dropping ? "Dropping…" : "Drop table"}
            </button>
            <button
              class="btn-sm-ghost"
              onclick={() => {
                confirmDrop = false;
                confirmDropText = "";
              }}>Cancel</button
            >
          </div>
        </div>
      </div>
    {/if}
  </div>

  {#if loading}
    <div class="loading-state">
      {#each { length: 6 } as _, i (i)}
        <div class="col-skeleton">
          <div class="skeleton" style="width: 32px; height: 32px; border-radius: 8px;"></div>
          <div class="skeleton" style="flex: 1; height: 12px; border-radius: 4px;"></div>
          <div class="skeleton" style="width: 80px; height: 20px; border-radius: 999px;"></div>
          <div class="skeleton" style="width: 60px; height: 12px; border-radius: 4px;"></div>
        </div>
      {/each}
    </div>
  {:else if table}
    <!-- Tabs -->
    <div class="detail-tabs">
      {#each tabs() as tab (tab.id)}
        <button
          class="detail-tab {activeTab === tab.id ? 'detail-tab--active' : ''}"
          onclick={() => (activeTab = tab.id as typeof activeTab)}
        >
          {tab.label}
          {#if tab.count > 0}
            <span class="tab-count">{tab.count}</span>
          {/if}
        </button>
      {/each}
    </div>

    <!-- Tab content -->
    {#if activeTab === "columns"}
      <div class="data-panel">
        <div class="panel-header">
          <h2 class="panel-title">
            Columns <span class="panel-count">{table.columns.length}</span>
          </h2>
          {#if !isReadOnly}
            <button class="btn-add-small" onclick={() => (showAddColumn = !showAddColumn)}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                ><path
                  d="M6 2v8M2 6h8"
                  stroke="currentColor"
                  stroke-width="1.3"
                  stroke-linecap="round"
                /></svg
              >
              Add column
            </button>
          {/if}
        </div>

        {#if showAddColumn}
          <div class="add-col-form">
            <div class="add-col-form__row">
              <input
                type="text"
                bind:value={newColName}
                placeholder="Column name"
                class="add-col-input"
              />
              <select bind:value={newColType} class="add-col-select">
                <option value="text">text</option>
                <option value="integer">integer</option>
                <option value="bigint">bigint</option>
                <option value="boolean">boolean</option>
                <option value="numeric">numeric</option>
                <option value="real">real</option>
                <option value="double precision">double precision</option>
                <option value="uuid">uuid</option>
                <option value="timestamp">timestamp</option>
                <option value="timestamptz">timestamptz</option>
                <option value="date">date</option>
                <option value="jsonb">jsonb</option>
                <option value="json">json</option>
                <option value="varchar">varchar</option>
              </select>
              <label class="add-col-nullable">
                <input type="checkbox" bind:checked={newColNullable} />
                Nullable
              </label>
              <input
                type="text"
                bind:value={newColDefault}
                placeholder="Default (optional)"
                class="add-col-input add-col-input--default"
              />
            </div>
            <div class="add-col-form__actions">
              <button
                class="btn-sm-brand"
                onclick={addColumn}
                disabled={addingColumn || !newColName.trim()}
              >
                {addingColumn ? "Adding…" : "Add column"}
              </button>
              <button
                class="btn-sm-ghost"
                onclick={() => {
                  showAddColumn = false;
                  newColName = "";
                  newColType = "text";
                  newColNullable = true;
                  newColDefault = "";
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        {/if}

        <div class="col-table">
          <div class="col-table__head">
            <span>Name</span>
            <span>Type</span>
            <span>Nullable</span>
            <span>Default</span>
            <span>Flags</span>
          </div>
          {#each table.columns as col (col.name)}
            <div class="col-row" class:col-row--pk={pkCols.includes(col.name)}>
              <div class="col-name-cell">
                {#if pkCols.includes(col.name)}
                  <span class="pk-badge" title="Primary key">PK</span>
                {/if}
                <span class="col-name">{col.name}</span>
                {#if col.comment}
                  <span class="col-comment-hint" title={col.comment}>
                    <svg width="11" height="11" viewBox="0 0 11 11" fill="none"
                      ><circle
                        cx="5.5"
                        cy="5.5"
                        r="4"
                        stroke="currentColor"
                        stroke-width="1"
                      /><path
                        d="M5.5 4v4M5.5 3v.5"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linecap="round"
                      /></svg
                    >
                  </span>
                {/if}
              </div>

              <div class="col-type-cell">
                <span
                  class="type-chip"
                  style="color: {typeColor(
                    col.data_type
                  )}; background: color-mix(in oklab, {typeColor(
                    col.data_type
                  )} 12%, transparent); border-color: color-mix(in oklab, {typeColor(
                    col.data_type
                  )} 25%, transparent)"
                >
                  {colTypeLabel(col)}
                </span>
              </div>

              <div class="col-nullable-cell">
                {#if col.nullable}
                  <span class="nullable-yes">nullable</span>
                {:else}
                  <span class="nullable-no">not null</span>
                {/if}
              </div>

              <div class="col-default-cell">
                <span class="col-default" title={col.default ?? ""}>{fmtDefault(col.default)}</span>
              </div>

              <div class="col-flags-cell">
                {#if col.is_primary_key}
                  <span class="flag-chip flag-chip--pk">key</span>
                {/if}
                {#if col.is_array}
                  <span class="flag-chip flag-chip--array">array</span>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {:else if activeTab === "indexes"}
      <div class="data-panel">
        <div class="panel-header">
          <h2 class="panel-title">
            Indexes <span class="panel-count">{table.indexes.length}</span>
          </h2>
        </div>
        {#if table.indexes.length === 0}
          <div class="panel-empty">No indexes on this table yet.</div>
        {:else}
          <div class="index-list">
            {#each table.indexes as idx (idx.name)}
              <div class="index-item">
                <div class="index-item__left">
                  <div class="index-icon">
                    <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
                      ><path
                        d="M2 6.5h9M2 3.5h6M2 9.5h4"
                        stroke="var(--dv-index)"
                        stroke-width="1.2"
                        stroke-linecap="round"
                      /></svg
                    >
                  </div>
                  <div>
                    <p class="index-name">{idx.name}</p>
                    <p class="index-meta">
                      {idx.method.toUpperCase()} on
                      <span class="mono">{idx.columns.join(", ")}</span>
                      {#if idx.predicate}<span class="index-predicate">
                          WHERE {idx.predicate}</span
                        >{/if}
                    </p>
                  </div>
                </div>
                <div class="index-chips">
                  {#if idx.unique}<span class="idx-chip idx-chip--unique">UNIQUE</span>{/if}
                  {#if idx.partial}<span class="idx-chip idx-chip--partial">PARTIAL</span>{/if}
                  <span class="idx-chip">{idx.method.toUpperCase()}</span>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {:else if activeTab === "fk"}
      <div class="data-panel">
        <div class="panel-header">
          <h2 class="panel-title">
            Foreign Keys <span class="panel-count">{table.foreign_keys.length}</span>
          </h2>
        </div>
        {#if table.foreign_keys.length === 0}
          <div class="panel-empty">No foreign keys on this table.</div>
        {:else}
          <div class="fk-list">
            {#each table.foreign_keys as fk (fk.name)}
              <div class="fk-item">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none"
                  ><path
                    d="M5 4H3a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2M11 4h2a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M5 8h6"
                    stroke="var(--dv-relation)"
                    stroke-width="1.2"
                    stroke-linecap="round"
                  /></svg
                >
                <div class="fk-body">
                  <p class="fk-name">{fk.name}</p>
                  <p class="fk-desc">
                    <span class="mono">{fk.columns.join(", ")}</span>
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none"
                      ><path
                        d="M2 6h8M7 3l3 3-3 3"
                        stroke="currentColor"
                        stroke-width="1.1"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      /></svg
                    >
                    <span class="mono"
                      >{fk.referred_schema}.{fk.referred_table}({fk.referred_columns.join(
                        ", "
                      )})</span
                    >
                  </p>
                  <p class="fk-actions-meta">ON DELETE {fk.on_delete} · ON UPDATE {fk.on_update}</p>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {:else if activeTab === "constraints"}
      <div class="data-panel">
        <div class="panel-header">
          <h2 class="panel-title">
            Constraints <span class="panel-count"
              >{table.check_constraints.length + table.unique_constraints.length}</span
            >
          </h2>
        </div>
        {#if table.check_constraints.length === 0 && table.unique_constraints.length === 0}
          <div class="panel-empty">No check or unique constraints on this table.</div>
        {:else}
          <div class="constraint-list">
            {#each table.unique_constraints as uc (uc.name)}
              <div class="constraint-item">
                <span class="constraint-type constraint-type--unique">UNIQUE</span>
                <span class="constraint-name">{uc.name}</span>
                <span class="constraint-expr mono">{uc.columns.join(", ")}</span>
              </div>
            {/each}
            {#each table.check_constraints as cc (cc.name)}
              <div class="constraint-item">
                <span class="constraint-type constraint-type--check">CHECK</span>
                <span class="constraint-name">{cc.name}</span>
                <span class="constraint-expr mono">{cc.expression}</span>
              </div>
            {/each}
          </div>
        {/if}
      </div>
    {:else if activeTab === "view_def" && table.view_definition}
      <div class="data-panel">
        <div class="panel-header">
          <h2 class="panel-title">View Definition</h2>
        </div>
        <div class="view-sql">
          <pre class="sql-block">{table.view_definition}</pre>
        </div>
      </div>
    {/if}
  {/if}
</div>

<style>
  .table-detail-page {
    padding: 1.5rem;
    max-width: 1100px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* Breadcrumb */
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-bottom: 0.5rem;
  }

  .bc-link {
    color: var(--brand);
    text-decoration: none;
    transition: color var(--duration-fast);
  }

  .bc-link:hover {
    color: var(--brand-hover);
  }

  .bc-current {
    color: var(--text-secondary);
  }

  /* Header */
  .detail-header {
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }

  .detail-header__top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .detail-title-row {
    display: flex;
    align-items: flex-start;
    gap: 0.875rem;
  }

  .table-kind-icon {
    width: 36px;
    height: 36px;
    border-radius: 9px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    margin-top: 2px;
  }

  .title-name-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .detail-title {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
    letter-spacing: -0.02em;
  }

  .icon-edit-btn {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 3px;
    border-radius: 4px;
    display: flex;
    opacity: 0;
    transition:
      opacity var(--duration-fast),
      color var(--duration-fast);
  }

  .title-name-row:hover .icon-edit-btn {
    opacity: 1;
  }
  .icon-edit-btn:hover {
    color: var(--text-primary);
  }

  .detail-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    flex-wrap: wrap;
  }

  .meta-chip {
    font-weight: 500;
  }
  .meta-mono {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .sep {
    opacity: 0.3;
  }

  /* Rename */
  .rename-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .rename-input {
    padding: 5px 10px;
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    background: var(--surface);
    border: 1.5px solid var(--brand);
    border-radius: var(--radius-md);
    outline: none;
    box-shadow: 0 0 0 3px var(--focus-ring);
  }

  /* Comment */
  .comment-box {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
  }

  .comment-input {
    padding: 0.5rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    resize: vertical;
    min-height: 56px;
    transition: border-color var(--duration-fast);
  }

  .comment-input:focus {
    border-color: var(--brand);
  }

  .comment-actions {
    display: flex;
    gap: 6px;
  }

  .table-comment-display {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    font-style: italic;
    line-height: 1.5;
  }

  /* Drop confirm */
  .drop-confirm {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 1rem;
    background: color-mix(in oklab, var(--error) 5%, var(--surface));
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }

  .drop-confirm svg {
    flex-shrink: 0;
    margin-top: 2px;
  }

  .drop-confirm__body {
    flex: 1;
  }
  .drop-confirm__body p {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0 0 0.625rem;
    line-height: 1.5;
  }
  .drop-confirm__body strong {
    color: var(--text-primary);
  }

  .drop-confirm__row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .drop-input {
    padding: 0.375rem 0.75rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    background: var(--surface);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-sm);
    outline: none;
    color: var(--text-primary);
    flex: 1;
    min-width: 0;
  }

  /* Actions */
  .detail-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    text-decoration: none;
    font-family: var(--font-sans);
    transition: all var(--duration-fast);
    white-space: nowrap;
  }

  .action-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .action-btn--brand {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }
  .action-btn--brand:hover {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
    color: #fff;
  }

  .action-btn--danger {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }
  .action-btn--danger:hover {
    background: color-mix(in oklab, var(--error) 15%, transparent);
  }

  /* Tabs */
  .detail-tabs {
    display: flex;
    gap: 0.25rem;
    border-bottom: 1px solid var(--border);
    flex-wrap: wrap;
  }

  .detail-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    cursor: pointer;
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast);
    font-family: var(--font-sans);
    white-space: nowrap;
  }

  .detail-tab:hover {
    color: var(--text-primary);
  }

  .detail-tab--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  .tab-count {
    font-size: 0.6875rem;
    font-family: var(--font-mono);
    background: var(--surface-subtle);
    padding: 1px 5px;
    border-radius: 999px;
    color: var(--text-muted);
  }

  /* Data panel */
  .data-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .panel-title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .panel-count {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    background: var(--surface-subtle);
    padding: 1px 6px;
    border-radius: 999px;
  }

  .panel-empty {
    padding: 2.5rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }

  /* Column table */
  .col-table {
    display: flex;
    flex-direction: column;
  }

  .col-table__head {
    display: grid;
    grid-template-columns: 2fr 1.5fr 1fr 1.5fr 1fr;
    gap: 0;
    padding: 0.5rem 1.125rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
  }

  .col-row {
    display: grid;
    grid-template-columns: 2fr 1.5fr 1fr 1.5fr 1fr;
    gap: 0;
    padding: 0.625rem 1.125rem;
    border-bottom: 1px solid var(--border);
    align-items: center;
    transition: background var(--duration-fast);
  }

  .col-row:last-child {
    border-bottom: none;
  }
  .col-row:hover {
    background: var(--surface-subtle);
  }

  .col-row--pk {
    background: color-mix(in oklab, var(--warning) 4%, var(--surface));
  }
  .col-row--pk:hover {
    background: color-mix(in oklab, var(--warning) 7%, var(--surface));
  }

  .col-name-cell {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .pk-badge {
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    color: var(--warning);
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    padding: 1px 4px;
    border-radius: 3px;
    letter-spacing: 0.05em;
    flex-shrink: 0;
  }

  .col-name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .col-comment-hint {
    color: var(--text-muted);
    cursor: help;
  }

  .type-chip {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    font-weight: 500;
    padding: 2px 7px;
    border-radius: 4px;
    border: 1px solid;
    display: inline-block;
    white-space: nowrap;
  }

  .nullable-yes {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .nullable-no {
    font-size: 0.75rem;
    color: var(--success);
    font-weight: 500;
  }

  .col-default {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .col-flags-cell {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }

  .flag-chip {
    font-size: 0.5625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 1px 5px;
    border-radius: 3px;
    border: 1px solid;
  }

  .flag-chip--pk {
    color: var(--warning);
    background: var(--warning-subtle);
    border-color: var(--warning-border);
  }
  .flag-chip--array {
    color: var(--pulse);
    background: var(--pulse-subtle);
    border-color: var(--pulse-border);
  }

  /* Indexes */
  .index-list {
    display: flex;
    flex-direction: column;
  }

  .index-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .index-item:last-child {
    border-bottom: none;
  }

  .index-item__left {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .index-icon {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background: color-mix(in oklab, var(--dv-index) 10%, transparent);
    border: 1px solid color-mix(in oklab, var(--dv-index) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .index-name {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 2px;
  }
  .index-meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }
  .index-meta .mono {
    font-family: var(--font-mono);
  }
  .index-predicate {
    color: var(--text-secondary);
    font-style: italic;
  }

  .index-chips {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .idx-chip {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
  }

  .idx-chip--unique {
    color: var(--success);
    background: var(--success-subtle);
    border-color: var(--success-border);
  }
  .idx-chip--partial {
    color: var(--warning);
    background: var(--warning-subtle);
    border-color: var(--warning-border);
  }

  /* Foreign keys */
  .fk-list {
    display: flex;
    flex-direction: column;
  }

  .fk-item {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .fk-item:last-child {
    border-bottom: none;
  }

  .fk-body {
    flex: 1;
  }

  .fk-name {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .fk-desc {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0 0 3px;
    flex-wrap: wrap;
  }

  .fk-desc .mono {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }

  .fk-actions-meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }

  /* Constraints */
  .constraint-list {
    display: flex;
    flex-direction: column;
  }

  .constraint-item {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .constraint-item:last-child {
    border-bottom: none;
  }

  .constraint-type {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 2px 7px;
    border-radius: 4px;
    border: 1px solid;
    flex-shrink: 0;
  }

  .constraint-type--unique {
    color: var(--success);
    background: var(--success-subtle);
    border-color: var(--success-border);
  }
  .constraint-type--check {
    color: var(--info);
    background: var(--info-subtle);
    border-color: var(--info-border);
  }

  .constraint-name {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    flex-shrink: 0;
  }

  .constraint-expr {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* View SQL */
  .view-sql {
    padding: 1rem;
  }

  .sql-block {
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 1rem;
    overflow-x: auto;
    line-height: 1.7;
    color: var(--text-primary);
    white-space: pre;
    margin: 0;
  }

  /* Loading */
  .loading-state {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .col-skeleton {
    display: grid;
    grid-template-columns: 32px 1fr 80px 60px;
    align-items: center;
    gap: 0.875rem;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .col-skeleton:last-child {
    border-bottom: none;
  }

  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  /* Small buttons */
  .btn-sm-brand {
    padding: 4px 12px;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }

  .btn-sm-brand:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-sm-ghost {
    padding: 4px 10px;
    background: none;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-add-small {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .btn-danger-sm {
    padding: 4px 12px;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-sm);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }

  .btn-danger-sm:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .mono {
    font-family: var(--font-mono);
  }

  /* Add column form */
  .add-col-form {
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  .add-col-form__row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .add-col-input {
    padding: 0.35rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    min-width: 140px;
    transition: border-color var(--duration-fast);
  }

  .add-col-input:focus {
    border-color: var(--brand);
  }
  .add-col-input--default {
    min-width: 120px;
  }

  .add-col-select {
    padding: 0.35rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    outline: none;
    cursor: pointer;
    transition: border-color var(--duration-fast);
  }

  .add-col-select:focus {
    border-color: var(--brand);
  }

  .add-col-nullable {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
    white-space: nowrap;
  }

  .add-col-form__actions {
    display: flex;
    gap: 6px;
  }

  @media (max-width: 768px) {
    .col-table__head,
    .col-row {
      grid-template-columns: 1fr 1fr;
    }
    .col-table__head span:nth-child(n + 3),
    .col-row > *:nth-child(n + 3) {
      display: none;
    }
  }
</style>
