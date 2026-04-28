<style>
  .meta-card {
    display: inline-flex;
    flex-direction: column;
    gap: 4px;
    min-width: 120px;
    padding: 10px 12px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
  }

  .meta-label {
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-muted);
  }

  .meta-value {
    font-size: 0.8125rem;
    color: var(--text-primary);
  }
</style>

<script lang="ts">
  import { page } from "$app/stores";
  import Button from "$lib/components/Button.svelte";
  import Spinner from "$lib/components/Spinner.svelte";
  import ConfirmModal from "$lib/components/ConfirmModal.svelte";
  import { authState } from "$lib/states/auth.svelte";
  import { schemaState } from "$lib/states/schema.svelte";
  import { workspaceState } from "$lib/states/workspace.svelte";
  import { pushToast } from "$lib/states/notifications.svelte";
  import { toUserMessage } from "$lib/api/errors";
  import * as schema from "$lib/api/schema";
  import type { SqlPreviewResponse, WorkspaceSummary } from "$lib/api/types";

  let { data }: { data: { workspace: WorkspaceSummary } } = $props();
  const tableName = $derived(($page.params as Record<string, string>).tableName);
  const connectionId = $derived(workspaceState.currentConnectionId);
  const isReadOnly = $derived(workspaceState.isReadOnly);
  const tableDetail = $derived(schemaState.details[tableName] ?? null);
  const columns = $derived(tableDetail?.columns ?? []);
  const loadError = $derived(schemaState.detailErrors[tableName] ?? null);
  const loading = $derived(
    Boolean(schemaState.detailLoading[tableName]) || (!tableDetail && !loadError)
  );

  let dropCol = $state<string | null>(null);
  let dropPreview = $state<SqlPreviewResponse | null>(null);
  let dropping = $state(false);

  $effect(() => {
    if (!connectionId || !authState.accessToken) return;

    schemaState.configure(connectionId, authState.accessToken, "public");
    void schemaState.ensureDetail(tableName);
  });

  async function initDropCol(colName: string) {
    if (!connectionId || !authState.accessToken) return;
    const r = await schema.dropColumn(
      connectionId,
      { table_name: tableName, column_name: colName, dry_run: true },
      { token: authState.accessToken }
    );
    if (!r.ok) {
      pushToast({ level: "error", title: toUserMessage(r.error) });
      return;
    }
    dropPreview = r.data;
    dropCol = colName;
  }

  async function confirmDropCol() {
    if (!dropCol || !dropPreview?.confirm_token || !connectionId || !authState.accessToken) return;
    dropping = true;
    const r = await schema.dropColumn(
      connectionId,
      {
        table_name: tableName,
        column_name: dropCol,
        confirmed: true,
        confirm_token: dropPreview.confirm_token,
      },
      { token: authState.accessToken }
    );
    dropping = false;
    if (!r.ok) {
      pushToast({ level: "error", title: toUserMessage(r.error) });
    } else {
      pushToast({ level: "success", title: `Column ${dropCol} dropped` });
      schemaState.dropDetail(tableName);
      await schemaState.ensureDetail(tableName, { force: true });
    }
    dropCol = null;
    dropPreview = null;
  }

  function formatRowEstimate(value: number | null): string {
    return value === null ? "Unknown row estimate" : `~${value.toLocaleString()} estimated rows`;
  }
</script>

<svelte:head><title>{tableName} — Schema — {data.workspace.name}</title></svelte:head>

<div style="max-width:960px;">
  <div
    style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:20px;gap:12px;flex-wrap:wrap;"
  >
    <div>
      <h1 style="font-size:1.375rem;font-weight:700;color:var(--text-primary);margin:0 0 4px;">
        {tableName}
      </h1>
      {#if tableDetail}
        <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0;">
          {columns.length} columns · {tableDetail.kind.replace("_", " ")} · {formatRowEstimate(
            tableDetail.row_count_estimate
          )}
        </p>
        {#if tableDetail.comment}
          <p style="font-size:0.75rem;color:var(--text-muted);margin:8px 0 0;">
            {tableDetail.comment}
          </p>
        {/if}
      {:else if loadError}
        <p style="font-size:0.8125rem;color:var(--danger, #ef4444);margin:0;">{loadError}</p>
      {/if}
    </div>
    <a href="/{data.workspace.id}/data/{tableName}"
      ><Button variant="secondary" size="sm">View data</Button></a
    >
  </div>

  {#if loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if tableDetail}
    <div style="display:grid;gap:16px;">
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        {#if tableDetail.primary_key.length > 0}
          <div class="meta-card">
            <span class="meta-label">Primary key</span>
            <span class="meta-value">{tableDetail.primary_key.join(", ")}</span>
          </div>
        {/if}
        <div class="meta-card">
          <span class="meta-label">Indexes</span>
          <span class="meta-value">{tableDetail.indexes.length}</span>
        </div>
        <div class="meta-card">
          <span class="meta-label">Foreign keys</span>
          <span class="meta-value">{tableDetail.foreign_keys.length}</span>
        </div>
        <div class="meta-card">
          <span class="meta-label">Checks</span>
          <span class="meta-value">{tableDetail.check_constraints.length}</span>
        </div>
      </div>

      <div
        style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;"
      >
        <div
          style="display:grid;grid-template-columns:minmax(0,1fr) 160px 60px minmax(0,180px) 40px;padding:8px 16px;font-size:0.6875rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid var(--border);"
        >
          <span>Name</span>
          <span>Type</span>
          <span>Null</span>
          <span>Default</span>
          <span></span>
        </div>
        {#each columns as col (col.name)}
          <div
            style="display:grid;grid-template-columns:minmax(0,1fr) 160px 60px minmax(0,180px) 40px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);"
          >
            <div style="min-width:0;">
              <span style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);">
                {col.name}
                {#if col.is_primary_key}
                  <span
                    style="font-size:0.5625rem;margin-left:4px;padding:1px 4px;border-radius:4px;background:rgba(99,102,241,0.15);color:var(--accent);font-weight:700;"
                    >PK</span
                  >
                {/if}
                {#if col.is_array}
                  <span
                    style="font-size:0.5625rem;margin-left:4px;padding:1px 4px;border-radius:4px;background:rgba(14,165,233,0.15);color:#38bdf8;font-weight:700;"
                    >ARRAY</span
                  >
                {/if}
              </span>
              {#if col.comment}
                <p
                  style="margin:4px 0 0;font-size:0.6875rem;color:var(--text-muted);line-height:1.4;"
                >
                  {col.comment}
                </p>
              {/if}
            </div>
            <span
              style="font-size:0.75rem;color:var(--text-secondary);font-family:var(--font-mono);"
            >
              {col.data_type}{#if col.element_type}
                [{col.element_type}]{/if}
            </span>
            <span style="font-size:0.75rem;color:var(--text-muted);"
              >{col.nullable ? "YES" : "NO"}</span
            >
            <span
              style="font-size:0.6875rem;color:var(--text-muted);font-family:var(--font-mono);overflow:hidden;text-overflow:ellipsis;"
            >
              {col.default ?? "—"}
            </span>
            {#if !isReadOnly && !col.is_primary_key}
              <button
                onclick={() => initDropCol(col.name)}
                style="background:none;border:none;color:var(--text-muted);cursor:pointer;padding:2px;"
                title="Drop column"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-2 14H7L5 6" />
                </svg>
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}
</div>

<ConfirmModal
  open={dropCol !== null}
  title="Drop column {dropCol}?"
  description="This will permanently remove this column and all its data."
  sql={dropPreview?.sql ?? []}
  confirmLabel="Drop column"
  loading={dropping}
  onconfirm={confirmDropCol}
  oncancel={() => {
    dropCol = null;
    dropPreview = null;
  }}
/>
