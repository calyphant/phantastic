<script lang="ts">
  import type { MigrationPromotionBundleResponse } from "$lib/api/types";

  interface Props {
    /**
     * The promotion run id — used to name the downloaded file per
     * § 4.7.10 (`promotion-run-{id}-bundle.json`).
     */
    promotionRunId: string;
    bundle: MigrationPromotionBundleResponse;
    /** Close the viewer sub-panel. */
    onClose?: () => void;
  }

  let { promotionRunId, bundle, onClose }: Props = $props();

  const expiresAt = $derived(bundle.expires_at ? new Date(bundle.expires_at) : null);
  const isExpired = $derived(!!(expiresAt && Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() < Date.now()));
  const signaturePresent = $derived(bundle.signature !== null && bundle.signature.trim().length > 0);

  const redactionSummary = $derived(bundle.redaction_summary ?? {});
  const redactionEntries = $derived(Object.entries(redactionSummary));
  const totalRedactions = $derived(
    redactionEntries.reduce((sum, [, v]) => {
      const n = typeof v === "number" ? v : Number(v);
      return Number.isFinite(n) ? sum + n : sum;
    }, 0)
  );

  const migrationList = $derived(bundle.bundle?.migrations ?? []);

  let copyStatus = $state<{ target: "checksum" | "signature" | null; ok: boolean }>({
    target: null,
    ok: false,
  });

  async function handleCopy(target: "checksum" | "signature"): Promise<void> {
    const value = target === "checksum" ? bundle.bundle_checksum : bundle.signature;
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      copyStatus = { target, ok: true };
    } catch {
      copyStatus = { target, ok: false };
    }
    setTimeout(() => {
      copyStatus = { target: null, ok: false };
    }, 1500);
  }

  function handleDownload(): void {
    if (isExpired) return;
    // Client-side JSON export per § 4.7.10: no separate backend route, the
    // response payload we already have is exactly what the file must
    // contain. Filename is deterministic so re-downloads overwrite in
    // most browsers instead of appending "(1)".
    const filename = `promotion-run-${promotionRunId}-bundle.json`;
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    // Release the object URL on the next microtask so the browser has
    // time to start the download before we free it.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function formatExpires(date: Date | null): string {
    if (!date) return "No expiry";
    if (!Number.isFinite(date.getTime())) return String(bundle.expires_at);
    return date.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function migrationLabel(m: unknown, i: number): string {
    if (m && typeof m === "object") {
      const obj = m as Record<string, unknown>;
      const label = obj.label ?? obj.name ?? obj.migration_label;
      if (typeof label === "string" && label.trim() !== "") return label;
      const id = obj.id ?? obj.migration_id;
      if (typeof id === "string") return id;
    }
    return `Migration ${i + 1}`;
  }
</script>

<section class="bundle-panel" aria-label="Promotion bundle viewer">
  <header class="bundle-panel__header">
    <div>
      <span class="bundle-panel__eyebrow">Bundle</span>
      <h3 class="bundle-panel__title">Signed migration bundle</h3>
      {#if isExpired}
        <span class="bundle-panel__banner bundle-panel__banner--warn" role="alert">
          This bundle expired {formatExpires(expiresAt)}. Re-create the promotion run
          to get a fresh bundle before applying.
        </span>
      {/if}
    </div>
    {#if onClose}
      <button
        type="button"
        class="bundle-panel__close"
        onclick={() => onClose?.()}
        aria-label="Close bundle viewer"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </button>
    {/if}
  </header>

  <dl class="bundle-panel__meta">
    <div>
      <dt>Checksum</dt>
      <dd class="bundle-panel__checksum">
        <code>{bundle.bundle_checksum}</code>
        <button
          type="button"
          class="bundle-panel__mini-btn"
          onclick={() => void handleCopy("checksum")}
          aria-label="Copy checksum"
        >
          {copyStatus.target === "checksum" ? (copyStatus.ok ? "Copied" : "Failed") : "Copy"}
        </button>
      </dd>
    </div>
    <div>
      <dt>Signature</dt>
      <dd class="bundle-panel__checksum">
        {#if signaturePresent}
          <span class="bundle-panel__pill bundle-panel__pill--ok" title="Signature present">
            Signed
          </span>
          <button
            type="button"
            class="bundle-panel__mini-btn"
            onclick={() => void handleCopy("signature")}
            aria-label="Copy signature"
          >
            {copyStatus.target === "signature"
              ? (copyStatus.ok ? "Copied" : "Failed")
              : "Copy"}
          </button>
        {:else}
          <span
            class="bundle-panel__pill bundle-panel__pill--warn"
            title="Bundle has no cryptographic signature"
          >
            Unsigned
          </span>
        {/if}
      </dd>
    </div>
    <div>
      <dt>Expires</dt>
      <dd class:bundle-panel__meta-warn={isExpired}>
        {formatExpires(expiresAt)}
      </dd>
    </div>
    <div>
      <dt>Encryption key</dt>
      <dd>
        {#if bundle.encryption_key_id}
          <code>{bundle.encryption_key_id}</code>
        {:else}
          <span class="bundle-panel__muted">None</span>
        {/if}
      </dd>
    </div>
  </dl>

  <section class="bundle-panel__section" aria-label="Redaction summary">
    <h4 class="bundle-panel__section-title">
      Redactions
      {#if totalRedactions > 0}
        <span class="bundle-panel__count">{totalRedactions}</span>
      {/if}
    </h4>
    {#if redactionEntries.length === 0}
      <p class="bundle-panel__empty">No redactions were applied to this bundle.</p>
    {:else}
      <ul class="bundle-panel__redactions">
        {#each redactionEntries as [key, count] (key)}
          <li>
            <span class="bundle-panel__redaction-key">{key}</span>
            <span class="bundle-panel__redaction-count">{String(count)}</span>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="bundle-panel__section" aria-label="Bundle migrations">
    <h4 class="bundle-panel__section-title">
      Migrations
      <span class="bundle-panel__count">{migrationList.length}</span>
    </h4>
    {#if migrationList.length === 0}
      <p class="bundle-panel__empty">Bundle contains no migrations.</p>
    {:else}
      <ol class="bundle-panel__migrations">
        {#each migrationList as migration, i (i)}
          <li class="bundle-panel__migration">
            <span class="bundle-panel__migration-index">{i + 1}</span>
            <span class="bundle-panel__migration-label">
              {migrationLabel(migration, i)}
            </span>
          </li>
        {/each}
      </ol>
    {/if}
  </section>

  <footer class="bundle-panel__footer">
    <button
      type="button"
      class="btn btn-primary"
      onclick={handleDownload}
      disabled={isExpired}
      title={isExpired
        ? "The bundle has expired. Re-create the promotion run before downloading."
        : undefined}
    >
      Download bundle
    </button>
  </footer>
</section>

<style>
  .bundle-panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.75rem;
    display: grid;
    gap: 0.75rem;
    min-width: 0;
  }
  .bundle-panel__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.5rem;
  }
  .bundle-panel__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .bundle-panel__title {
    margin: 0.125rem 0 0;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text-primary);
  }
  .bundle-panel__banner {
    display: inline-block;
    margin-top: 0.375rem;
    padding: 0.375rem 0.5rem;
    border-radius: 6px;
    font-size: 0.75rem;
    line-height: 1.4;
  }
  .bundle-panel__banner--warn {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    color: var(--warning);
    border: 1px solid color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .bundle-panel__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .bundle-panel__close:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .bundle-panel__meta {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
    margin: 0;
  }
  .bundle-panel__meta div {
    display: grid;
    gap: 2px;
    padding: 6px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    min-width: 0;
  }
  .bundle-panel__meta dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .bundle-panel__meta dd {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bundle-panel__meta code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    display: block;
  }
  .bundle-panel__meta-warn {
    color: var(--warning);
  }
  .bundle-panel__muted {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .bundle-panel__checksum {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    min-width: 0;
  }
  .bundle-panel__checksum code {
    flex: 1;
    min-width: 0;
  }

  .bundle-panel__mini-btn {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 0.6875rem;
    cursor: pointer;
  }
  .bundle-panel__mini-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .bundle-panel__pill {
    display: inline-flex;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .bundle-panel__pill--ok {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }
  .bundle-panel__pill--warn {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .bundle-panel__section {
    display: grid;
    gap: 0.375rem;
  }
  .bundle-panel__section-title {
    margin: 0;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
  }
  .bundle-panel__count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    color: var(--text-muted);
  }
  .bundle-panel__empty {
    margin: 0;
    padding: 0.5rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
    border: 1px dashed var(--border);
    border-radius: 6px;
  }

  .bundle-panel__redactions {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.125rem;
  }
  .bundle-panel__redactions li {
    display: flex;
    justify-content: space-between;
    padding: 3px 6px;
    font-size: 0.75rem;
    background: var(--surface-subtle);
    border-radius: 4px;
  }
  .bundle-panel__redaction-key {
    color: var(--text-primary);
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
  }
  .bundle-panel__redaction-count {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .bundle-panel__migrations {
    list-style: none;
    padding: 0.25rem;
    margin: 0;
    display: grid;
    gap: 0.125rem;
    max-height: 320px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface-subtle);
    contain: content;
  }
  .bundle-panel__migration {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 0.5rem;
    padding: 4px 6px;
    border-radius: 4px;
    background: var(--surface);
    border: 1px solid var(--border);
    content-visibility: auto;
    contain-intrinsic-size: auto 24px;
  }
  .bundle-panel__migration-index {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.6875rem;
    color: var(--text-muted);
    min-width: 1.75em;
    text-align: right;
  }
  .bundle-panel__migration-label {
    font-size: 0.75rem;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bundle-panel__footer {
    display: flex;
    justify-content: flex-end;
  }
</style>
