<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/backups/storage/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    BackupsGetStorageResponse,
    BackupsStorageConfig,
    BackupsStorageProvider,
    BackupsStorageSummaryResponse,
    ConnectionResponse,
  } from "$lib/api";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });
  const backupsApi = api.engine.backups;
  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);

  // ── Config + summary state ──
  let config = $state<BackupsGetStorageResponse | null>(null);
  let summary = $state<BackupsStorageSummaryResponse | null>(null);
  let loading = $state(true);
  let fetchError = $state("");
  let forbidden = $state(false);

  // ── Setup / relocate form ──
  let provider = $state<BackupsStorageProvider>("aws");
  let region = $state("");
  let accountId = $state("");
  let endpoint = $state("");
  let bucket = $state("");
  let accessKeyId = $state("");
  let secretAccessKey = $state("");
  let forcePathStyle = $state<boolean | null>(null);
  let verifySsl = $state(true);
  let saving = $state(false);

  // ── Rotate form ──
  let showRotate = $state(false);
  let rotateKeyId = $state("");
  let rotateSecret = $state("");
  let rotating = $state(false);

  // ── Disable ──
  let showDisable = $state(false);
  let disabling = $state(false);

  // ── Limit ──
  let limitGb = $state("");
  let limitUnlimited = $state(false);
  let savingLimit = $state(false);

  const current = $derived<BackupsStorageConfig | null>(config?.current_storage ?? null);

  function failMessage(status: number | undefined, fallback: string): string {
    const scoped = workspaceScopedStatusMessage(status);
    return scoped?.message ?? fallback;
  }

  async function loadAll() {
    loading = true;
    fetchError = "";
    forbidden = false;
    try {
      const [cfgRes, sumRes] = await Promise.all([
        backupsApi.getStorage(),
        backupsApi.getStorageSummary(),
      ]);
      if (!cfgRes.ok && cfgRes.meta.status === 403) {
        forbidden = true;
        fetchError = "Storage settings require an admin role in this workspace.";
      } else if (!cfgRes.ok) {
        fetchError = failMessage(
          cfgRes.meta.status,
          cfgRes.error.error ?? "Couldn't load storage settings."
        );
      } else {
        config = cfgRes.data;
        prefillFromCurrent(cfgRes.data.current_storage);
      }
      if (sumRes.ok) {
        summary = sumRes.data;
      } else if (!forbidden && sumRes.meta.status !== 403) {
        fetchError = failMessage(
          sumRes.meta.status,
          sumRes.error.error ?? "Couldn't load storage usage."
        );
      }
    } catch {
      fetchError = "Network error.";
    } finally {
      loading = false;
    }
  }

  function prefillFromCurrent(row: BackupsStorageConfig | null) {
    if (!row) return;
    provider = row.provider;
    region = row.region ?? "";
    endpoint = row.endpoint ?? "";
    bucket = row.bucket;
    forcePathStyle = row.force_path_style;
    verifySsl = row.verify_ssl;
  }

  function nullIfEmpty(value: string): string | null {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }

  async function saveConfig() {
    if (saving) return;
    if (!bucket.trim() || !accessKeyId.trim() || !secretAccessKey.trim()) {
      toast.error("Missing fields", "Bucket, access key ID, and secret are required.");
      return;
    }
    if ((provider === "aws" || provider === "b2" || provider === "wasabi") && !region.trim()) {
      toast.error("Region required", `Provider "${provider}" needs a region.`);
      return;
    }
    if (provider === "r2" && !accountId.trim()) {
      toast.error("Account ID required", "R2 needs the Cloudflare account ID.");
      return;
    }
    if ((provider === "minio" || provider === "self_hosted") && !endpoint.trim()) {
      toast.error("Endpoint required", `Provider "${provider}" needs an endpoint URL.`);
      return;
    }
    saving = true;
    try {
      const res = await backupsApi.putStorage({
        provider,
        region: nullIfEmpty(region),
        account_id: nullIfEmpty(accountId),
        endpoint: nullIfEmpty(endpoint),
        bucket: bucket.trim(),
        access_key_id: accessKeyId.trim(),
        secret_access_key: secretAccessKey,
        force_path_style: forcePathStyle,
        verify_ssl: verifySsl,
      });
      if (res.ok) {
        secretAccessKey = "";
        toast.success(
          "Storage saved",
          "New backups land at the new location; existing ones keep working."
        );
        await loadAll();
      } else {
        // 422 detail carries the probe failure verbatim.
        toast.error("Storage not saved", res.error.error);
      }
    } catch {
      toast.error("Network error");
    } finally {
      saving = false;
    }
  }

  async function rotateCredentials() {
    if (rotating) return;
    if (!rotateKeyId.trim() || !rotateSecret.trim()) {
      toast.error("Missing fields", "Both the new key ID and secret are required.");
      return;
    }
    rotating = true;
    try {
      const res = await backupsApi.rotateStorageCredentials({
        access_key_id: rotateKeyId.trim(),
        secret_access_key: rotateSecret,
      });
      if (res.ok) {
        rotateKeyId = "";
        rotateSecret = "";
        showRotate = false;
        toast.success(
          "Credentials rotated",
          "Only the key changed — backup locations are untouched."
        );
        await loadAll();
      } else if (res.meta.status === 404) {
        toast.error("No storage configured", "Set up BYO-S3 storage first.");
      } else {
        toast.error("Rotation failed", res.error.error);
      }
    } catch {
      toast.error("Network error");
    } finally {
      rotating = false;
    }
  }

  async function disableStorage() {
    if (disabling) return;
    disabling = true;
    showDisable = false;
    try {
      const res = await backupsApi.disableStorage();
      if (res.ok) {
        toast.success("BYO-S3 disabled", "New backups go to Calyphant-managed storage.");
        await loadAll();
      } else {
        toast.error("Couldn't disable", failMessage(res.meta.status, res.error.error));
      }
    } catch {
      toast.error("Network error");
    } finally {
      disabling = false;
    }
  }

  async function saveLimit() {
    if (savingLimit) return;
    savingLimit = true;
    try {
      const value = limitUnlimited
        ? null
        : Math.max(0, Math.round(Number(limitGb) * 1_073_741_824));
      if (!limitUnlimited && (!Number.isFinite(value) || limitGb.trim() === "")) {
        toast.error("Invalid limit", "Enter a size in GB, or clear the cap entirely.");
        return;
      }
      const res = await backupsApi.setStorageLimit({ storage_limit_bytes: value });
      if (res.ok) {
        if (res.data.over_limit && res.data.message) {
          toast.warning("Limit saved — currently over it", res.data.message);
        } else {
          toast.success("Limit saved", "The new cap is in effect.");
        }
        await loadAll();
      } else {
        toast.error("Couldn't save", failMessage(res.meta.status, res.error.error));
      }
    } catch {
      toast.error("Network error");
    } finally {
      savingLimit = false;
    }
  }

  function fmtBytes(bytes: number | null): string {
    if (bytes === null || bytes === undefined) return "—";
    if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`;
    return `${(bytes / 1_073_741_824).toFixed(2)} GB`;
  }

  function fmtDate(iso: string | null): string {
    if (!iso) return "—";
    return new Date(iso).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }

  onMount(loadAll);
</script>

<svelte:head>
  <title>Backup Storage — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="st-page">
  <div class="breadcrumb">
    <a href="/w/{slug}/connections/{connId}/backups" class="breadcrumb__link">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
        <path
          d="M9 2L4 7l5 5"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      Backups
    </a>
    <span class="breadcrumb__sep">/</span>
    <span class="breadcrumb__current">Storage</span>
  </div>

  <div class="st-header">
    <h1 class="st-header__title">Backup storage</h1>
    <p class="st-header__sub">
      Calyphant-managed by default, or bring your own S3-compatible bucket. Quotas and retention
      only ever apply to the managed pool.
    </p>
  </div>

  {#if loading}
    <div class="loading-state">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" class="spin">
        <circle cx="14" cy="14" r="11" stroke="var(--border)" stroke-width="2" />
        <path
          d="M14 3a11 11 0 0 1 11 11"
          stroke="var(--brand)"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
      <p>Loading storage settings…</p>
    </div>
  {:else if fetchError}
    <div class="error-state">
      <p>{fetchError}</p>
      {#if forbidden}
        <a class="btn-outline" href="/w/{slug}/connections/{connId}/backups">Back to backups</a>
      {:else}
        <button class="btn-ghost" onclick={loadAll}>Retry</button>
      {/if}
    </div>
  {:else}
    {#if summary}
      {#if summary.over_limit}
        <div class="over-limit-banner" role="alert">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <circle cx="7" cy="7" r="5.5" stroke="var(--warning)" stroke-width="1.1" />
            <path
              d="M7 4.5v2.5M7 9v.3"
              stroke="var(--warning)"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
          <p>
            Over your own storage cap — new external backups are refused until you free space or
            raise the limit below. Being over is allowed; nothing was deleted.
          </p>
        </div>
      {/if}
      <div class="pool-grid">
        <div class="pool-card">
          <span class="pool-card__label">Calyphant-managed · counts toward plan</span>
          <span class="pool-card__bytes">{fmtBytes(summary.calyphant.total_bytes)}</span>
          <span class="pool-card__meta">
            {summary.calyphant.backup_count} backups
            {#if summary.calyphant.oldest}
              · since {fmtDate(summary.calyphant.oldest)}{/if}
          </span>
        </div>
        <div class="pool-card">
          <span class="pool-card__label">Your own storage · your cost</span>
          <span class="pool-card__bytes">{fmtBytes(summary.external.total_bytes)}</span>
          <span class="pool-card__meta">
            {summary.external.backup_count} backups
            {#if summary.external.oldest}
              · since {fmtDate(summary.external.oldest)}{/if}
          </span>
        </div>
      </div>

      <section class="st-card">
        <h2 class="st-card__title">External storage cap (your policy)</h2>
        <p class="st-card__desc">
          Optional self-imposed ceiling on your own bucket. Lowering it below current usage is
          allowed — new backups block until you free space or raise it again.
        </p>
        <div class="limit-row">
          <label class="check-row">
            <input type="checkbox" bind:checked={limitUnlimited} />
            <span>Unlimited (clear the cap)</span>
          </label>
          {#if !limitUnlimited}
            <label class="limit-field">
              <span>Cap in GB</span>
              <input
                type="number"
                min="0"
                step="1"
                class="field__input mono"
                bind:value={limitGb}
                placeholder={summary.storage_limit_bytes !== null
                  ? String(Math.round(summary.storage_limit_bytes / 1_073_741_824))
                  : "e.g. 500"}
              />
            </label>
          {/if}
          <button class="btn-primary" onclick={saveLimit} disabled={savingLimit}>
            {savingLimit ? "Saving…" : "Save cap"}
          </button>
        </div>
        {#if summary.storage_limit_bytes !== null}
          <p class="st-card__meta">Current cap: {fmtBytes(summary.storage_limit_bytes)}</p>
        {/if}
      </section>
    {/if}

    {#if current}
      <section class="st-card">
        <h2 class="st-card__title">Connected: {current.provider} · {current.bucket}</h2>
        <div class="kv-grid">
          <span>Endpoint</span><span class="mono">{current.endpoint ?? "—"}</span>
          <span>Region</span><span class="mono">{current.region ?? "—"}</span>
          <span>Path style</span><span
            >{current.force_path_style ? "forced" : "virtual-hosted"}</span
          >
          <span>Verify TLS</span><span
            >{current.verify_ssl ? "yes" : "no — downloads stream through the backend"}</span
          >
          <span>Credentials</span><span
            >{current.access_key_configured ? "configured (secret never shown)" : "missing"}</span
          >
          <span>Validated</span><span>{fmtDate(current.validated_at)}</span>
          {#if !current.capabilities.presigned_downloads_supported}
            <span>Downloads</span><span
              >Proxied stream — counts against monthly egress like managed downloads.</span
            >
          {/if}
        </div>
        <div class="wz-row">
          <button class="btn-outline" onclick={() => (showRotate = !showRotate)}>
            {showRotate ? "Hide rotation" : "Rotate credentials"}
          </button>
          <button class="btn-danger-ghost" onclick={() => (showDisable = true)}
            >Disable BYO-S3</button
          >
        </div>
        {#if showRotate}
          <div class="rotate-form">
            <p class="st-card__desc">Only the key changes — backup locations are untouched.</p>
            <label class="field">
              <span>New access key ID</span>
              <input
                type="text"
                class="field__input mono"
                bind:value={rotateKeyId}
                autocomplete="off"
              />
            </label>
            <label class="field">
              <span>New secret access key</span>
              <input
                type="password"
                class="field__input mono"
                bind:value={rotateSecret}
                autocomplete="new-password"
              />
            </label>
            <button class="btn-primary" onclick={rotateCredentials} disabled={rotating}>
              {rotating ? "Rotating…" : "Rotate"}
            </button>
          </div>
        {/if}
      </section>
    {:else}
      <section class="st-card">
        <h2 class="st-card__title">Connect your own bucket</h2>
        <p class="st-card__desc">
          New backups will land at the new address; existing ones keep resolving through their
          pinned locations. Saving probes the endpoint first — an unvalidated config is never made
          current.
        </p>
        <div class="form-grid">
          <label class="field">
            <span>Provider</span>
            <select class="field__input" bind:value={provider}>
              <option value="aws">AWS S3</option>
              <option value="r2">Cloudflare R2</option>
              <option value="b2">Backblaze B2</option>
              <option value="minio">MinIO</option>
              <option value="wasabi">Wasabi</option>
              <option value="self_hosted">Self-hosted S3</option>
            </select>
          </label>
          {#if provider === "aws" || provider === "b2" || provider === "wasabi"}
            <label class="field">
              <span>Region (required)</span>
              <input
                type="text"
                class="field__input mono"
                bind:value={region}
                placeholder="us-east-1"
              />
            </label>
          {/if}
          {#if provider === "r2"}
            <label class="field">
              <span>Account ID (required)</span>
              <input type="text" class="field__input mono" bind:value={accountId} />
            </label>
          {/if}
          {#if provider === "minio" || provider === "self_hosted"}
            <label class="field">
              <span>Endpoint URL (required)</span>
              <input
                type="text"
                class="field__input mono"
                bind:value={endpoint}
                placeholder="https://…"
              />
            </label>
            <label class="check-row">
              <input type="checkbox" bind:checked={verifySsl} />
              <span>Verify TLS (off routes downloads through the backend)</span>
            </label>
          {/if}
          <label class="field">
            <span>Bucket (required)</span>
            <input type="text" class="field__input mono" bind:value={bucket} />
          </label>
          <label class="field">
            <span>Access key ID (required)</span>
            <input
              type="text"
              class="field__input mono"
              bind:value={accessKeyId}
              autocomplete="off"
            />
          </label>
          <label class="field">
            <span>Secret access key (required, never shown again)</span>
            <input
              type="password"
              class="field__input mono"
              bind:value={secretAccessKey}
              autocomplete="new-password"
            />
          </label>
        </div>
        <div class="wz-row">
          <button class="btn-primary" onclick={saveConfig} disabled={saving}>
            {saving ? "Probing & saving…" : current ? "Relocate storage" : "Connect storage"}
          </button>
        </div>
      </section>
    {/if}
  {/if}
</div>

{#if showDisable}
  <div class="overlay" role="dialog" aria-modal="true" aria-label="Disable BYO-S3">
    <div class="dialog">
      <div class="dialog__body">
        <h3 class="dialog__title">Disable BYO-S3?</h3>
        <p class="dialog__desc">
          New backups revert to Calyphant-managed storage. Existing external backups keep working
          through their pinned locations — nothing is touched.
        </p>
      </div>
      <div class="dialog__footer">
        <button class="btn-ghost" onclick={() => (showDisable = false)}>Cancel</button>
        <button class="btn-danger" onclick={disableStorage} disabled={disabling}>
          {disabling ? "Disabling…" : "Disable"}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .st-page {
    max-width: 960px;
    margin: 0 auto;
    padding: 1.75rem 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }
  .breadcrumb {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  .breadcrumb__link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-secondary);
    text-decoration: none;
  }
  .breadcrumb__link:hover {
    color: var(--brand);
  }
  .breadcrumb__sep {
    opacity: 0.4;
  }
  .breadcrumb__current {
    color: var(--text-primary);
    font-weight: 500;
  }
  .st-header__title {
    font-size: 1.5rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 3px;
    letter-spacing: -0.02em;
    font-family: var(--font-mono);
  }
  .st-header__sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 62ch;
    line-height: 1.5;
  }
  .loading-state,
  .error-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.875rem;
    padding: 5rem 2rem;
    text-align: center;
    font-size: 0.875rem;
    color: var(--text-muted);
  }
  .spin {
    animation: bk-spin 1s linear infinite;
  }
  @keyframes bk-spin {
    to {
      transform: rotate(360deg);
    }
  }
  .over-limit-banner {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.875rem 1.25rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .over-limit-banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }
  .over-limit-banner p {
    margin: 0;
  }
  .pool-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.75rem;
  }
  @media (max-width: 640px) {
    .pool-grid {
      grid-template-columns: 1fr;
    }
  }
  .pool-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    padding: 0.875rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .pool-card__label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.07em;
    color: var(--text-muted);
  }
  .pool-card__bytes {
    font-size: 1.125rem;
    font-weight: 700;
    font-family: var(--font-mono);
    color: var(--text-primary);
  }
  .pool-card__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .st-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }
  .st-card__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }
  .st-card__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .st-card__meta {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
  }
  .kv-grid {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.375rem 1rem;
    font-size: 0.8125rem;
  }
  .kv-grid > span:nth-child(odd) {
    color: var(--text-muted);
  }
  .kv-grid > span:nth-child(even) {
    color: var(--text-primary);
    word-break: break-all;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .wz-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .limit-row {
    display: flex;
    align-items: flex-end;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .check-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .check-row input {
    accent-color: var(--brand);
  }
  .limit-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .field__input {
    padding: 0.5625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
  }
  .field__input:focus {
    border-color: var(--brand);
  }
  .field__input.mono {
    font-family: var(--font-mono);
  }
  select.field__input {
    cursor: pointer;
  }
  .form-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.875rem;
  }
  @media (max-width: 640px) {
    .form-grid {
      grid-template-columns: 1fr;
    }
  }
  .rotate-form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--border);
  }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-outline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: var(--surface);
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    text-decoration: none;
    white-space: nowrap;
  }
  .btn-outline:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-ghost:hover {
    color: var(--text-primary);
  }
  .btn-danger-ghost {
    display: inline-flex;
    align-items: center;
    padding: 0.4375rem 0.875rem;
    color: var(--error);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    background: var(--error-subtle);
  }
  .btn-danger {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1rem;
    background: var(--error);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-danger:hover:not(:disabled) {
    filter: brightness(1.08);
  }
  .btn-danger:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 500;
    display: flex;
    align-items: center;
    justify-content: center;
    backdrop-filter: blur(3px);
  }
  .dialog {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-xl);
    width: min(420px, calc(100vw - 2rem));
    overflow: hidden;
  }
  .dialog__body {
    padding: 1.25rem;
  }
  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 0.5rem;
  }
  .dialog__desc {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .dialog__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  @media (max-width: 640px) {
    .st-page {
      padding: 1rem;
    }
  }
</style>
