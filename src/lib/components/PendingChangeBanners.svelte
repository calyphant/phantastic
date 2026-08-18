<script lang="ts">
  import type { PendingSchemaChange } from "$lib/api";

  interface Props {
    changes?: PendingSchemaChange[] | null;
    connectionId: string;
    workspaceSlug: string;
    title?: string;
    emptyTitle?: string;
    onrefresh?: () => void | Promise<void>;
  }

  let {
    changes = [],
    connectionId,
    workspaceSlug,
    title = "Pending schema changes",
    emptyTitle = "No pending schema changes",
    onrefresh,
  }: Props = $props();

  const visibleChanges = $derived((changes ?? []).filter(Boolean));
  const hasChanges = $derived(visibleChanges.length > 0);
  // Timeline route — the fake `?tab=active#apply-queue` deep-link this used to
  // carry was invented; the timeline surface (§ 4.1.1) has no such tab or
  // anchor. Land on the timeline itself and let the user pick from there.
  const applyQueueHref = $derived(
    `/w/${workspaceSlug}/connections/${connectionId}/migrations`
  );

  function asText(value: unknown): string | null {
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return null;
  }

  function asStringList(value: unknown): string[] {
    return Array.isArray(value)
      ? value.map(asText).filter((item): item is string => item !== null)
      : [];
  }

  function migrationId(change: PendingSchemaChange): string | null {
    return asText(change.migration_id) ?? asText(change.id);
  }

  function predecessorId(change: PendingSchemaChange): string | null {
    return asText(change.predecessor_migration_id) ?? asText(change.blocker_id);
  }

  function extensionName(change: PendingSchemaChange): string | null {
    return asText(change.extension_name) ?? asStringList(change.extensions_required)[0] ?? null;
  }

  function objectLabel(change: PendingSchemaChange): string {
    const schema = asText(change.schema_name) ?? "public";
    const table = asText(change.table_name);
    const type = asText(change.object_type);
    const object = asText(change.object_name);
    if (table && type && object && object !== table)
      return `${schema}.${table} · ${type} ${object}`;
    if (table) return `${schema}.${table}`;
    if (type && object) return `${schema} · ${type} ${object}`;
    return schema;
  }

  function summary(change: PendingSchemaChange): string {
    return (
      asText(change.message) ??
      asText(change.source_action)?.replaceAll("_", " ") ??
      asText(change.status)?.replaceAll("_", " ") ??
      "Backend reported a pending schema change."
    );
  }

  function sourceLabel(change: PendingSchemaChange): string | null {
    const domain = asText(change.source_domain);
    const action = asText(change.source_action);
    if (domain && action) return `${domain} / ${action}`;
    return domain ?? action;
  }

  // Migration detail is a slide-in owned by the timeline page (§ 4.2.1); the
  // dedicated detail deep-link route (§ 4.1.2) doesn't exist yet — todo task
  // 11 builds it. Until then, land on the timeline with a `?migration=` query
  // param that the timeline reads to open the panel for that row. When the
  // deep-link page ships, this can switch to `/migrations/${id}` — the check
  // in `scripts/check-pending-change-banner-links.mjs` verifies whatever URL
  // shape lives here still resolves to a real route file.
  function migrationHref(id: string): string {
    return `/w/${workspaceSlug}/connections/${connectionId}/migrations?migration=${encodeURIComponent(id)}`;
  }

  function extensionHref(name: string): string {
    return `/w/${workspaceSlug}/connections/${connectionId}/extensions?extension=${encodeURIComponent(name)}`;
  }

  function conflictCodes(change: PendingSchemaChange): string[] {
    return asStringList(change.conflict_codes);
  }

  function affectedObjectLabels(change: PendingSchemaChange): string[] {
    return (Array.isArray(change.affected_objects) ? change.affected_objects : [])
      .map((object) => {
        const table = asText(object.table_name);
        const type = asText(object.type);
        const name = asText(object.name);
        if (table && name) return `${table}.${name}`;
        if (type && name) return `${type}:${name}`;
        return table ?? name ?? type;
      })
      .filter((item): item is string => item !== null);
  }
</script>

{#if hasChanges}
  <section class="pending-change-stack" aria-label={title}>
    <div class="pending-change-stack__header">
      <div>
        <p class="pending-change-stack__eyebrow">Contract watch</p>
        <h3>{title}</h3>
      </div>
      <div class="pending-change-stack__actions">
        <a class="pending-change-link pending-change-link--queue" href={applyQueueHref}
          >Apply queue</a
        >
        {#if onrefresh}
          <button type="button" class="pending-change-refresh" onclick={onrefresh}>Refresh</button>
        {/if}
      </div>
    </div>

    <div class="pending-change-list">
      {#each visibleChanges as change, index (`pending-${migrationId(change) ?? objectLabel(change)}-${index}`)}
        {@const migId = migrationId(change)}
        {@const predId = predecessorId(change)}
        {@const extName = extensionName(change)}
        {@const codes = conflictCodes(change)}
        {@const affected = affectedObjectLabels(change)}
        <article class="pending-change-card">
          <div class="pending-change-card__main">
            <div class="pending-change-card__topline">
              <span class="pending-change-object">{objectLabel(change)}</span>
              {#if change.status}<span class="pending-change-pill">{change.status}</span>{/if}
              {#if change.conflict_severity}<span class="pending-change-pill"
                  >severity: {change.conflict_severity}</span
                >{/if}
              {#if change.risk_level}<span class="pending-change-pill"
                  >risk: {change.risk_level}</span
                >{/if}
            </div>
            <p class="pending-change-summary">{summary(change)}</p>
            <div class="pending-change-meta">
              {#if sourceLabel(change)}<span>source: <code>{sourceLabel(change)}</code></span>{/if}
              {#if codes.length}<span>codes: <code>{codes.join(", ")}</code></span>{/if}
              {#if affected.length}<span>affected: <code>{affected.join(", ")}</code></span>{/if}
            </div>
          </div>
          <div class="pending-change-card__links">
            {#if migId}<a class="pending-change-link" href={migrationHref(migId)}
                >Migration detail</a
              >{/if}
            {#if predId}<a class="pending-change-link" href={migrationHref(predId)}>Predecessor</a
              >{/if}
            {#if extName}<a class="pending-change-link" href={extensionHref(extName)}
                >Install extension</a
              >{/if}
          </div>
          {#if Array.isArray(change.conflict_options) && change.conflict_options.length > 0}
            <details class="pending-change-options">
              <summary>Conflict options <span>{change.conflict_options.length}</span></summary>
              <pre>{JSON.stringify(change.conflict_options, null, 2)}</pre>
            </details>
          {/if}
        </article>
      {/each}
    </div>
  </section>
{:else if emptyTitle}
  <section class="pending-change-empty" aria-label={emptyTitle}>{emptyTitle}</section>
{/if}

<style>
  .pending-change-stack {
    display: grid;
    gap: 0.75rem;
    padding: 0.875rem;
    border: 1px solid color-mix(in srgb, var(--warning) 28%, var(--border));
    border-radius: var(--radius-xl, 14px);
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--warning) 8%, transparent), transparent 45%),
      var(--surface);
  }

  .pending-change-stack__header,
  .pending-change-card,
  .pending-change-card__links,
  .pending-change-stack__actions,
  .pending-change-meta {
    display: flex;
    gap: 0.625rem;
  }

  .pending-change-stack__header {
    align-items: flex-start;
    justify-content: space-between;
  }

  .pending-change-stack__eyebrow {
    margin: 0 0 0.125rem;
    color: var(--warning);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .pending-change-stack h3 {
    margin: 0;
    color: var(--text-primary);
    font-size: 0.95rem;
  }

  .pending-change-list {
    display: grid;
    gap: 0.625rem;
  }

  .pending-change-card {
    align-items: flex-start;
    justify-content: space-between;
    flex-wrap: wrap;
    padding: 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 10px);
    background: color-mix(in srgb, var(--surface-subtle) 72%, transparent);
  }

  .pending-change-card__main {
    min-width: min(100%, 28rem);
    flex: 1;
  }

  .pending-change-card__topline {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .pending-change-object {
    color: var(--text-primary);
    font-family: var(--font-mono);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .pending-change-pill {
    padding: 0.125rem 0.4rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    color: var(--text-secondary);
    background: var(--surface);
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .pending-change-summary {
    margin: 0.45rem 0 0;
    color: var(--text-secondary);
    font-size: 0.84rem;
    line-height: 1.45;
  }

  .pending-change-meta {
    flex-wrap: wrap;
    margin-top: 0.5rem;
    color: var(--text-muted);
    font-size: 0.72rem;
  }

  .pending-change-meta code {
    color: var(--text-secondary);
    font-family: var(--font-mono);
  }

  .pending-change-card__links,
  .pending-change-stack__actions {
    align-items: center;
    flex-wrap: wrap;
  }

  .pending-change-link,
  .pending-change-refresh {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 1.75rem;
    padding: 0.3rem 0.55rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 650;
    text-decoration: none;
    cursor: pointer;
  }

  .pending-change-link:hover,
  .pending-change-refresh:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .pending-change-link--queue {
    border-color: color-mix(in srgb, var(--warning) 35%, var(--border));
  }

  .pending-change-options {
    flex-basis: 100%;
    margin-top: 0.375rem;
  }

  .pending-change-options summary {
    cursor: pointer;
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 700;
  }

  .pending-change-options pre {
    overflow: auto;
    max-height: 14rem;
    margin: 0.5rem 0 0;
    padding: 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    color: var(--text-secondary);
    background: var(--surface);
    font-size: 0.72rem;
  }

  .pending-change-empty {
    padding: 0.5rem 0.625rem;
    border: 1px dashed var(--border);
    border-radius: var(--radius-md, 8px);
    color: var(--text-muted);
    font-size: 0.75rem;
  }
</style>
