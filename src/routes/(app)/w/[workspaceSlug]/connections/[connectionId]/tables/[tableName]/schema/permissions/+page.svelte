<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/permissions/+page.svelte -->
<script lang="ts">
  import { getContext } from "svelte";
  import { page } from "$app/stores";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "../context";

  const ctx = getContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY);

  // is_read_only is the only real, backend-returned signal available today — there is no
  // grants/GRANT-REVOKE API on SchemaApi or TablesApi, so this section stays a read-only stub
  // rather than implying write capability that doesn't exist (locked decision #2).
  const conn = $derived($page.data?.connection);
</script>

<div class="schema-section" id="schema-panel-permissions">
  <div class="section-head section-head--static">
    <span class="section-head__title">Permissions</span>
  </div>

  <div class="not-supported-banner">
    Table-level grants and role permissions are not yet exposed by the backend API. This section
    shows what's currently knowable.
  </div>

  <div class="permissions-info">
    {#if ctx.isReadOnly}
      <div class="perm-row perm-row--warn">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
          ><path d="M6.5 1.5L11.5 11H1.5L6.5 1.5z" stroke="var(--warning)" stroke-width="1.1" stroke-linejoin="round" /><path
            d="M6.5 5v3M6.5 9.5v.5"
            stroke="var(--warning)"
            stroke-width="1.2"
            stroke-linecap="round"
          /></svg
        >
        <span>This connection has <strong>read-only</strong> privileges. Schema changes and data writes are disabled.</span>
      </div>
    {:else}
      <div class="perm-row perm-row--ok">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none"
          ><circle cx="6.5" cy="6.5" r="5" stroke="var(--success)" stroke-width="1.1" /><path
            d="M4 6.5l1.5 1.5 3-3"
            stroke="var(--success)"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          /></svg
        >
        <span>Read and write access granted</span>
      </div>
    {/if}

    <div class="insight-card">
      <strong>Connection name</strong>
      <span class="mono">{conn?.name ?? "Unknown"}</span>
    </div>

    <div class="insight-card">
      <strong>Policies vs. Permissions</strong>
      <span>
        Policies are row-level rules — they filter which individual rows a role can see or change.
        Permissions are table/role-level access grants controlling whether a role can touch the
        table at all. A table grant and an RLS policy are not the same thing.
      </span>
    </div>

    <p class="perm-note">
      No table-level GRANT/REVOKE management is available in this workspace yet. Use your database
      client for detailed privilege management.
    </p>
  </div>
</div>

<style>
  .schema-section {
    border-bottom: 1px solid var(--border);
  }

  .schema-section > .section-head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    padding: 0.875rem 1.25rem;
  }

  .section-head__title {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .not-supported-banner {
    margin: 0 1.25rem 1rem;
    padding: 0.625rem 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    background: var(--surface-subtle);
    border: 1px dashed var(--border);
    border-radius: var(--radius-md);
  }

  .permissions-info {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0 1.25rem 1.25rem;
  }

  .perm-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 0.75rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
  }

  .perm-row--warn {
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    color: var(--text-secondary);
  }

  .perm-row--ok {
    background: color-mix(in oklab, var(--success) 8%, transparent);
    border: 1px solid var(--success-border);
    color: var(--text-secondary);
  }

  .insight-card {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .mono {
    font-family: var(--font-mono);
  }

  .perm-note {
    font-size: 0.75rem;
    color: var(--text-muted);
    font-style: italic;
    margin: 0;
  }
</style>
