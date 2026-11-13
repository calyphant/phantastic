<script lang="ts">
  import {
    hasRenderableSchemaChangeState,
    isReviewRequiredSchemaChange,
    normalizeSchemaChangeResponse,
    type CanonicalSchemaChangeResult,
    type VisualMigrationContractResponse,
  } from "#lib/domain/schema-change-state.ts";

  type PanelTone = "default" | "compact";

  interface Props {
    response?: unknown;
    title?: string;
    tone?: PanelTone;
    showEmpty?: boolean;
  }

  let {
    response = null,
    title = "Schema change state",
    tone = "default",
    showEmpty = false,
  }: Props = $props();

  const raw = $derived(
    (typeof response === "object" && response !== null ? response : {}) as Record<string, unknown>
  );
  const state = $derived(
    normalizeSchemaChangeResponse(response as VisualMigrationContractResponse | null)
  );
  const isCompact = $derived(tone === "compact");
  const reviewRequired = $derived(
    isReviewRequiredSchemaChange(response as VisualMigrationContractResponse | null)
  );
  const dependencyChain = $derived(
    uniqueStrings([
      ...stringsFromUnknown(raw.dependencies),
      ...stringsFromUnknown(raw.dependency_chain),
      ...stringsFromUnknown(raw.required_dependencies),
      ...stringsFromUnknown(raw.missing_dependencies),
      ...state.extensions_required,
    ])
  );
  const hasContent = $derived(
    showEmpty ||
      hasRenderableSchemaChangeState(response as VisualMigrationContractResponse | null) ||
      hasAnyContractField(raw, state)
  );

  function hasOwn(record: Record<string, unknown>, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(record, key);
  }

  function asText(value: unknown): string | null {
    if (typeof value === "string" && value.length > 0) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "boolean") return value ? "Yes" : "No";
    return null;
  }

  function stringsFromUnknown(value: unknown): string[] {
    if (typeof value === "string" && value.length > 0) return [value];
    if (!Array.isArray(value)) return [];
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && !Array.isArray(item)) {
          const record = item as Record<string, unknown>;
          return asText(record.name) ?? asText(record.extension) ?? asText(record.extension_name);
        }
        return null;
      })
      .filter((item): item is string => item !== null);
  }

  function uniqueStrings(values: string[]): string[] {
    return values.filter((item, index, all) => all.indexOf(item) === index);
  }

  function displayValue(value: unknown): string {
    const text = asText(value);
    if (text !== null) return text;
    if (value == null) return "—";
    return JSON.stringify(value, null, 2);
  }

  function fieldText(key: string, fallback?: unknown): string | null {
    if (hasOwn(raw, key)) return displayValue(raw[key]);
    return asText(fallback);
  }

  function fieldPresent(key: string, fallback?: unknown): boolean {
    if (hasOwn(raw, key)) return true;
    if (Array.isArray(fallback)) return fallback.length > 0;
    return fallback !== null && fallback !== undefined;
  }

  function arrayPresent(key: string, values: unknown[]): boolean {
    return hasOwn(raw, key) || values.length > 0;
  }

  function objectPresent(key: string, value: unknown): boolean {
    return hasOwn(raw, key) || value !== null;
  }

  function migrationId(): string | null {
    return state.migration_id ?? asText(raw.id);
  }

  function migrationVersion(): string | null {
    return state.migration_version ?? asText(raw.version);
  }

  function migrationLabel(): string | null {
    return state.migration_label ?? asText(raw.label);
  }

  function statusTone(status: string | null): string {
    if (status === "applied") return "success";
    if (
      status === "blocked" ||
      status === "dependency-missing" ||
      status === "failed" ||
      status === "refresh-needed"
    )
      return "danger";
    if (
      status === "queued" ||
      status === "applying" ||
      status === "pending" ||
      status === "needs-review"
    )
      return "warning";
    return "neutral";
  }

  function riskTone(risk: string | null): string {
    if (risk === "destructive" || risk === "security_sensitive" || risk === "risky")
      return "danger";
    if (risk === "normal") return "warning";
    if (risk === "safe") return "success";
    return "neutral";
  }

  function formatCode(value: unknown): string {
    if (typeof value === "string") return value;
    return JSON.stringify(value, null, 2);
  }

  function hasAnyContractField(
    record: Record<string, unknown>,
    normalized: CanonicalSchemaChangeResult
  ): boolean {
    const scalarFields = [
      "status",
      "code",
      "message",
      "migration_id",
      "version",
      "migration_version",
      "label",
      "migration_label",
      "parent_id",
      "series_id",
      "pending_predecessor_count",
      "apply_mode",
      "risk_level",
      "conflict_severity",
      "source_domain",
      "source_action",
      "extension_name",
      "extension_display_name",
      "privileged",
      "security_sensitive",
      "requires_confirmation",
      "applied",
      "schema_epoch",
      "current_schema_epoch",
      "client_schema_epoch",
      "current_table_epoch",
      "client_table_epoch",
      "stale_scope",
      "advisory_conflict_explanation",
      "advisory_only",
    ];

    return (
      scalarFields.some((field) => hasOwn(record, field)) ||
      normalized.sql.length > 0 ||
      normalized.affected_objects.length > 0 ||
      normalized.risk_reasons.length > 0 ||
      normalized.conflicts.length > 0 ||
      hasOwn(record, "conflict_options") ||
      hasOwn(record, "conflict_codes") ||
      normalized.warnings.length > 0 ||
      normalized.next_actions.length > 0 ||
      normalized.apply_lease_state !== null ||
      normalized.extensions_required.length > 0 ||
      stringsFromUnknown(record.dependencies).length > 0 ||
      stringsFromUnknown(record.dependency_chain).length > 0 ||
      stringsFromUnknown(record.required_dependencies).length > 0 ||
      stringsFromUnknown(record.missing_dependencies).length > 0 ||
      normalized.epochs.object_schema_epochs.length > 0 ||
      normalized.epochs.changed_columns.length > 0 ||
      normalized.epochs.changed_objects.length > 0 ||
      normalized.required_schema_changes.length > 0 ||
      normalized.optional_schema_changes.length > 0 ||
      normalized.epochs.schema_epoch_metadata !== null ||
      normalized.parser_fallback_objects.length > 0
    );
  }
</script>

{#if hasContent}
  <section
    class:schema-state-panel--compact={isCompact}
    class="schema-state-panel"
    aria-label={title}
  >
    <div class="schema-state-panel__header">
      <div>
        <p class="schema-state-panel__eyebrow">Schema contract</p>
        <h3 class="schema-state-panel__title">{title}</h3>
      </div>
      {#if state.status || reviewRequired || fieldPresent("applied", state.applied)}
        <div class="schema-state-panel__badges">
          {#if state.status}
            <span class="schema-state-chip schema-state-chip--{statusTone(state.status)}">
              {state.status}
            </span>
          {/if}
          {#if reviewRequired}
            <span class="schema-state-chip schema-state-chip--warning">Review required</span>
          {/if}
          {#if fieldPresent("applied", state.applied)}
            <span
              class="schema-state-chip schema-state-chip--{state.applied ? 'success' : 'neutral'}"
            >
              Applied: {fieldText("applied", state.applied)}
            </span>
          {/if}
        </div>
      {/if}
    </div>

    {#if fieldPresent("code", state.code) || fieldPresent("message", state.message) || fieldPresent("error", state.error) || fieldPresent("risk_level", state.risk_level)}
      <div class="schema-state-panel__summary">
        {#if fieldPresent("code", state.code)}
          <div class="schema-state-summary-item">
            <span>Code</span>
            <code>{fieldText("code", state.code)}</code>
          </div>
        {/if}
        {#if fieldPresent("risk_level", state.risk_level)}
          <div class="schema-state-summary-item">
            <span>Risk</span>
            <strong class="schema-state-risk schema-state-risk--{riskTone(state.risk_level)}">
              {fieldText("risk_level", state.risk_level)}
            </strong>
          </div>
        {/if}
        {#if fieldPresent("message", state.message)}
          <div class="schema-state-message">{fieldText("message", state.message)}</div>
        {/if}
        {#if fieldPresent("error", state.error)}
          <div class="schema-state-message schema-state-message--error">
            {fieldText("error", state.error)}
          </div>
        {/if}
        {#if reviewRequired}
          <div class="schema-state-message schema-state-message--review">
            Backend marked this change as review-required. Apply is blocked until the review
            workflow returns an explicit backend state that allows continuation.
          </div>
        {/if}
      </div>
    {/if}

    <div class="schema-state-grid">
      {#if migrationId()}
        <div class="schema-state-kv"><span>migration id</span><code>{migrationId()}</code></div>
      {/if}
      {#if migrationVersion()}
        <div class="schema-state-kv">
          <span>migration version</span><code>{migrationVersion()}</code>
        </div>
      {/if}
      {#if migrationLabel()}
        <div class="schema-state-kv">
          <span>migration label</span><strong>{migrationLabel()}</strong>
        </div>
      {/if}
      {#if fieldPresent("parent_id", state.parent_id)}
        <div class="schema-state-kv">
          <span>parent id</span><code>{fieldText("parent_id", state.parent_id)}</code>
        </div>
      {/if}
      {#if fieldPresent("series_id", state.series_id)}
        <div class="schema-state-kv">
          <span>series id</span><code>{fieldText("series_id", state.series_id)}</code>
        </div>
      {/if}
      {#if fieldPresent("pending_predecessor_count", state.pending_predecessor_count)}
        <div class="schema-state-kv">
          <span>pending predecessors</span><strong
            >{fieldText("pending_predecessor_count", state.pending_predecessor_count)}</strong
          >
        </div>
      {/if}
      {#if fieldPresent("apply_mode", raw.apply_mode)}
        <div class="schema-state-kv">
          <span>apply mode</span><code>{fieldText("apply_mode", raw.apply_mode)}</code>
        </div>
      {/if}
      {#if fieldPresent("requires_confirmation", state.requires_confirmation)}
        <div class="schema-state-kv">
          <span>requires confirmation</span><strong
            >{fieldText("requires_confirmation", state.requires_confirmation)}</strong
          >
        </div>
      {/if}
      {#if fieldPresent("schema_epoch", state.epochs.schema_epoch)}
        <div class="schema-state-kv">
          <span>schema epoch</span><code
            >{fieldText("schema_epoch", state.epochs.schema_epoch)}</code
          >
        </div>
      {/if}
      {#if fieldPresent("current_schema_epoch", state.epochs.current_schema_epoch)}
        <div class="schema-state-kv">
          <span>current schema epoch</span><code
            >{fieldText("current_schema_epoch", state.epochs.current_schema_epoch)}</code
          >
        </div>
      {/if}
      {#if fieldPresent("client_schema_epoch", state.epochs.client_schema_epoch)}
        <div class="schema-state-kv">
          <span>client schema epoch</span><code
            >{fieldText("client_schema_epoch", state.epochs.client_schema_epoch)}</code
          >
        </div>
      {/if}
      {#if fieldPresent("current_table_epoch", state.epochs.current_table_epoch)}
        <div class="schema-state-kv">
          <span>current table epoch</span><code
            >{fieldText("current_table_epoch", state.epochs.current_table_epoch)}</code
          >
        </div>
      {/if}
      {#if fieldPresent("client_table_epoch", state.epochs.client_table_epoch)}
        <div class="schema-state-kv">
          <span>client table epoch</span><code
            >{fieldText("client_table_epoch", state.epochs.client_table_epoch)}</code
          >
        </div>
      {/if}
      {#if fieldPresent("stale_scope", state.epochs.stale_scope)}
        <div class="schema-state-kv">
          <span>stale scope</span><code>{fieldText("stale_scope", state.epochs.stale_scope)}</code>
        </div>
      {/if}
      {#if fieldPresent("conflict_severity", raw.conflict_severity)}
        <div class="schema-state-kv">
          <span>conflict severity</span><code
            >{fieldText("conflict_severity", raw.conflict_severity)}</code
          >
        </div>
      {/if}
      {#if fieldPresent("source_domain", raw.source_domain)}
        <div class="schema-state-kv">
          <span>source domain</span><code>{fieldText("source_domain", raw.source_domain)}</code>
        </div>
      {/if}
      {#if fieldPresent("source_action", raw.source_action)}
        <div class="schema-state-kv">
          <span>source action</span><code>{fieldText("source_action", raw.source_action)}</code>
        </div>
      {/if}
      {#if fieldPresent("extension_name", raw.extension_name)}
        <div class="schema-state-kv">
          <span>extension</span><code>{fieldText("extension_name", raw.extension_name)}</code>
        </div>
      {/if}
      {#if fieldPresent("privileged", raw.privileged)}
        <div class="schema-state-kv">
          <span>privileged</span><strong>{fieldText("privileged", raw.privileged)}</strong>
        </div>
      {/if}
      {#if fieldPresent("security_sensitive", raw.security_sensitive)}
        <div class="schema-state-kv">
          <span>security sensitive</span><strong
            >{fieldText("security_sensitive", raw.security_sensitive)}</strong
          >
        </div>
      {/if}
      {#if fieldPresent("advisory_only", state.advisory_only)}
        <div class="schema-state-kv">
          <span>advisory only</span><strong
            >{fieldText("advisory_only", state.advisory_only)}</strong
          >
        </div>
      {/if}
    </div>

    {#if state.sql.length > 0}
      <details class="schema-state-section" open={!isCompact}>
        <summary>sql <span>{state.sql.length}</span></summary>
        <div class="schema-state-sql-list">
          {#each state.sql as statement, index (`sql-${index}`)}
            <pre class="schema-state-sql"><code>{statement}</code></pre>
          {/each}
        </div>
      </details>
    {/if}

    {#if arrayPresent("affected_objects", state.affected_objects)}
      <details class="schema-state-section" open={!isCompact}>
        <summary>affected objects <span>{state.affected_objects.length}</span></summary>
        {@render JsonList(state.affected_objects)}
      </details>
    {/if}

    {#if arrayPresent("risk_reasons", state.risk_reasons)}
      <details class="schema-state-section" open={!isCompact}>
        <summary>risk reasons <span>{state.risk_reasons.length}</span></summary>
        {@render StringList(state.risk_reasons)}
      </details>
    {/if}

    {#if arrayPresent("conflicts", state.conflicts)}
      <details class="schema-state-section" open>
        <summary>conflicts <span>{state.conflicts.length}</span></summary>
        {@render JsonList(state.conflicts)}
      </details>
    {/if}

    {#if Array.isArray(raw.conflict_codes) && raw.conflict_codes.length > 0}
      <details class="schema-state-section" open>
        <summary>conflict codes <span>{raw.conflict_codes.length}</span></summary>
        {@render JsonList(raw.conflict_codes)}
      </details>
    {/if}

    {#if Array.isArray(raw.conflict_options) && raw.conflict_options.length > 0}
      <details class="schema-state-section" open>
        <summary>conflict options <span>{raw.conflict_options.length}</span></summary>
        {@render JsonList(raw.conflict_options)}
      </details>
    {/if}

    {#if arrayPresent("warnings", state.warnings)}
      <details class="schema-state-section" open>
        <summary>warnings <span>{state.warnings.length}</span></summary>
        {@render JsonList(state.warnings)}
      </details>
    {/if}

    {#if arrayPresent("next_actions", state.next_actions)}
      <details class="schema-state-section" open>
        <summary>next actions <span>{state.next_actions.length}</span></summary>
        {@render JsonList(state.next_actions)}
      </details>
    {/if}

    {#if objectPresent("apply_lease_state", state.apply_lease_state)}
      <details class="schema-state-section" open>
        <summary>apply lease state</summary>
        {@render JsonBlock(state.apply_lease_state)}
      </details>
    {/if}

    {#if arrayPresent("extensions_required", state.extensions_required)}
      <details class="schema-state-section" open>
        <summary>extensions required <span>{state.extensions_required.length}</span></summary>
        {@render StringList(state.extensions_required)}
      </details>
    {/if}

    {#if dependencyChain.length > 0}
      <details class="schema-state-section" open>
        <summary>dependency chain <span>{dependencyChain.length}</span></summary>
        {@render StringList(dependencyChain)}
      </details>
    {/if}

    {#if arrayPresent("object_schema_epochs", state.epochs.object_schema_epochs)}
      <details class="schema-state-section" open={!isCompact}>
        <summary
          >object schema epochs <span>{state.epochs.object_schema_epochs.length}</span></summary
        >
        {@render JsonList(state.epochs.object_schema_epochs)}
      </details>
    {/if}

    {#if arrayPresent("changed_columns", state.epochs.changed_columns)}
      <details class="schema-state-section" open={!isCompact}>
        <summary>changed columns <span>{state.epochs.changed_columns.length}</span></summary>
        {@render StringList(state.epochs.changed_columns)}
      </details>
    {/if}

    {#if arrayPresent("changed_objects", state.epochs.changed_objects)}
      <details class="schema-state-section" open={!isCompact}>
        <summary>changed objects <span>{state.epochs.changed_objects.length}</span></summary>
        {@render JsonList(state.epochs.changed_objects)}
      </details>
    {/if}

    {#if arrayPresent("required_schema_changes", state.required_schema_changes)}
      <details class="schema-state-section" open>
        <summary
          >required schema changes <span>{state.required_schema_changes.length}</span></summary
        >
        {@render JsonList(state.required_schema_changes)}
      </details>
    {/if}

    {#if arrayPresent("optional_schema_changes", state.optional_schema_changes)}
      <details class="schema-state-section" open={!isCompact}>
        <summary
          >optional schema changes <span>{state.optional_schema_changes.length}</span></summary
        >
        {@render JsonList(state.optional_schema_changes)}
      </details>
    {/if}

    {#if objectPresent("schema_epoch_metadata", state.epochs.schema_epoch_metadata)}
      <details class="schema-state-section" open={!isCompact}>
        <summary>schema epoch metadata</summary>
        {@render JsonBlock(state.epochs.schema_epoch_metadata)}
      </details>
    {/if}

    {#if arrayPresent("parser_fallback_objects", state.parser_fallback_objects)}
      <details class="schema-state-section" open={!isCompact}>
        <summary
          >parser fallback objects <span>{state.parser_fallback_objects.length}</span></summary
        >
        {@render JsonList(state.parser_fallback_objects)}
      </details>
    {/if}

    {#if fieldPresent("advisory_conflict_explanation", state.advisory_conflict_explanation)}
      <details class="schema-state-section" open>
        <summary>advisory conflict explanation</summary>
        <p class="schema-state-copy">
          {fieldText("advisory_conflict_explanation", state.advisory_conflict_explanation)}
        </p>
      </details>
    {/if}
  </section>
{:else if showEmpty}
  <section class="schema-state-panel schema-state-panel--empty" aria-label={title}>
    <p>No schema-change contract fields were returned.</p>
  </section>
{/if}

{#snippet JsonBlock(value: unknown)}
  <pre class="schema-state-json"><code>{formatCode(value)}</code></pre>
{/snippet}

{#snippet JsonList(values: unknown[])}
  {#if values.length > 0}
    <div class="schema-state-json-list">
      {#each values as value, index (`json-${index}`)}
        <pre class="schema-state-json"><code>{formatCode(value)}</code></pre>
      {/each}
    </div>
  {:else}
    <p class="schema-state-empty-text">No entries.</p>
  {/if}
{/snippet}

{#snippet StringList(values: string[])}
  {#if values.length > 0}
    <ul class="schema-state-list">
      {#each values as value, index (`string-${index}`)}
        <li>{value}</li>
      {/each}
    </ul>
  {:else}
    <p class="schema-state-empty-text">No entries.</p>
  {/if}
{/snippet}

<style>
  .schema-state-panel {
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background:
      linear-gradient(135deg, color-mix(in oklab, var(--brand) 5%, transparent), transparent 42%),
      var(--surface);
    box-shadow: 0 1px 0 color-mix(in oklab, white 4%, transparent) inset;
    overflow: hidden;
  }

  .schema-state-panel--compact {
    border-radius: var(--radius-md, 10px);
  }

  .schema-state-panel--empty {
    padding: 0.75rem 1rem;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .schema-state-panel__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.875rem 1rem;
    border-bottom: 1px solid var(--border);
  }

  .schema-state-panel__eyebrow {
    margin: 0 0 0.1875rem;
    color: var(--text-muted);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .schema-state-panel__title {
    margin: 0;
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 800;
    letter-spacing: -0.01em;
  }

  .schema-state-panel__badges {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.375rem;
  }

  .schema-state-chip {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.1875rem 0.5rem;
    font-size: 0.6875rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    white-space: nowrap;
  }

  .schema-state-chip--success {
    color: var(--success);
    border-color: var(--success-border);
    background: var(--success-subtle);
  }

  .schema-state-chip--warning {
    color: var(--warning);
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }

  .schema-state-chip--danger {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }

  .schema-state-chip--neutral {
    color: var(--text-secondary);
    background: var(--surface-subtle);
  }

  .schema-state-panel__summary {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, auto));
    gap: 0.5rem;
    padding: 0.875rem 1rem;
    border-bottom: 1px solid var(--border);
  }

  .schema-state-summary-item,
  .schema-state-message {
    border: 1px solid var(--border);
    border-radius: 10px;
    background: color-mix(in oklab, var(--surface-subtle) 82%, transparent);
    padding: 0.5625rem 0.6875rem;
    min-width: 0;
  }

  .schema-state-summary-item span {
    display: block;
    margin-bottom: 0.25rem;
    color: var(--text-muted);
    font-size: 0.625rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }

  .schema-state-summary-item code,
  .schema-state-kv code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    overflow-wrap: anywhere;
  }

  .schema-state-risk {
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .schema-state-risk--success {
    color: var(--success);
  }
  .schema-state-risk--warning {
    color: var(--warning);
  }
  .schema-state-risk--danger {
    color: var(--error);
  }
  .schema-state-risk--neutral {
    color: var(--text-secondary);
  }

  .schema-state-message {
    grid-column: 1 / -1;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .schema-state-message--error {
    color: var(--error);
    border-color: var(--error-border);
    background: var(--error-subtle);
  }

  .schema-state-message--review {
    color: var(--warning);
    border-color: var(--warning-border);
    background: var(--warning-subtle);
  }

  .schema-state-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    border-bottom: 1px solid var(--border);
  }

  .schema-state-kv {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.1875rem;
    padding: 0.6875rem 0.875rem;
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    background: color-mix(in oklab, var(--surface-subtle) 55%, transparent);
  }

  .schema-state-kv span {
    color: var(--text-muted);
    font-size: 0.625rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }

  .schema-state-kv strong {
    color: var(--text-primary);
    font-size: 0.8125rem;
    overflow-wrap: anywhere;
  }

  .schema-state-section {
    border-top: 1px solid var(--border);
  }

  .schema-state-section:first-of-type {
    border-top: 0;
  }

  .schema-state-section summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    cursor: pointer;
    padding: 0.6875rem 1rem;
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    list-style: none;
  }

  .schema-state-section summary::-webkit-details-marker {
    display: none;
  }

  .schema-state-section summary span {
    border-radius: 999px;
    padding: 0.0625rem 0.4375rem;
    background: var(--surface-subtle);
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
  }

  .schema-state-sql-list,
  .schema-state-json-list {
    display: grid;
    gap: 0.5rem;
    padding: 0 1rem 1rem;
  }

  .schema-state-sql,
  .schema-state-json {
    margin: 0;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--surface-subtle);
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: 0.75rem;
    line-height: 1.55;
    overflow: auto;
    padding: 0.6875rem 0.75rem;
    white-space: pre-wrap;
  }

  .schema-state-sql {
    color: var(--text-primary);
  }

  .schema-state-list {
    display: grid;
    gap: 0.375rem;
    margin: 0;
    padding: 0 1rem 1rem 2rem;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .schema-state-copy,
  .schema-state-empty-text {
    margin: 0;
    padding: 0 1rem 1rem;
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .schema-state-empty-text {
    color: var(--text-muted);
    font-style: italic;
  }
</style>
