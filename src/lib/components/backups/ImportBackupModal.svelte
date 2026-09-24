<script lang="ts">
  import { createCalyphantApi, type BackupsApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";

  interface Props {
    api?: BackupsApi;
    connectionId: string;
    onClose: () => void;
    onImported: (backupId: string) => void;
  }

  let { api, connectionId, onClose, onImported }: Props = $props();

  const client: BackupsApi = $derived(
    api ?? createCalyphantApi({ getAccessToken: () => readAccessToken() }).engine.backups
  );

  const MAX_BYTES = 5 * 1024 * 1024;

  let file = $state<File | null>(null);
  let fileError = $state("");
  let importing = $state(false);
  let controller: AbortController | null = null;
  let fileInput: HTMLInputElement | null = null;

  function pickFile() {
    fileInput?.click();
  }

  function onFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const picked = input.files?.[0] ?? null;
    fileError = "";
    if (!picked) {
      file = null;
      return;
    }
    if (picked.size > MAX_BYTES) {
      file = null;
      fileError = `"${picked.name}" is ${(picked.size / 1_048_576).toFixed(1)} MB — the import endpoint accepts at most 5 MiB. There is no multipart import path for larger files.`;
      return;
    }
    file = picked;
  }

  function fmtBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1_048_576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1_048_576).toFixed(1)} MB`;
  }

  async function importBackup() {
    if (!file || importing) return;
    importing = true;
    controller?.abort();
    controller = new AbortController();
    try {
      const res = await client.importBackup(
        { connection_id: connectionId, file },
        undefined,
        controller.signal
      );
      if (res.ok) {
        toast.success("Backup imported", "It is completed and ready to restore from.");
        onImported(res.data.backup_id);
        return;
      }
      const kind = client.classifyFailure(res);
      if (kind === "import_too_large") {
        fileError = "File exceeds 5 MiB — shrink it or pick another file.";
      } else if (kind === "validation") {
        // 422 carries the raw parse/HMAC message — display it directly.
        toast.error("Invalid backup file", res.error.error);
      } else {
        const scoped = workspaceScopedStatusMessage(res.meta.status);
        if (scoped) toast.error(scoped.title, scoped.message);
        else toast.error("Import failed", res.error.error);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      toast.error("Import failed", "Network error.");
    } finally {
      importing = false;
      controller = null;
    }
  }

  function cancel() {
    controller?.abort();
    onClose();
  }
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-label="Import backup">
  <div class="dialog">
    <div class="dialog__head">
      <div class="dialog__icon">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M8 13V5M5 8l3-3 3 3M2 13h12"
            stroke="var(--brand)"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </div>
      <h3 class="dialog__title">Import backup</h3>
      <button class="dialog__close" aria-label="Close" onclick={cancel}>
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path
            d="M2 2l10 10M12 2L2 12"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
    <div class="dialog__body">
      <p class="dialog__desc">
        Re-upload a <span class="mono">.calyph</span> file you downloaded earlier (for example a pre-restore
        snapshot). Its signature is verified before it becomes restorable.
      </p>
      <input
        type="file"
        accept=".calyph,.calyph.gz"
        class="sr-only"
        bind:this={fileInput}
        onchange={onFileChange}
      />
      {#if file}
        <div class="file-chip">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path
              d="M2 7l3.5 3.5L12 4"
              stroke="var(--success)"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <div class="file-chip__text">
            <span class="file-chip__name">{file.name}</span>
            <span class="file-chip__size">{fmtBytes(file.size)}</span>
          </div>
          <button class="file-chip__change" onclick={pickFile}>Change</button>
        </div>
      {:else}
        <button class="drop-zone" onclick={pickFile}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path
              d="M10 13V5M6.5 8.5 10 5l3.5 3.5M3 16h14"
              stroke="var(--text-muted)"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>Choose a .calyph file</span>
          <span class="drop-zone__hint">Max 5 MiB</span>
        </button>
      {/if}
      {#if fileError}
        <div class="inline-error" role="alert">{fileError}</div>
      {/if}
    </div>
    <div class="dialog__footer">
      <button class="btn-ghost" onclick={cancel}>Cancel</button>
      <button class="btn-primary" onclick={importBackup} disabled={!file || importing}>
        {#if importing}
          <span class="spin-xs spin-xs--white" aria-hidden="true"></span>
          Importing…
        {:else}
          Import backup
        {/if}
      </button>
    </div>
  </div>
</div>

<style>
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
    width: min(460px, calc(100vw - 2rem));
    overflow: hidden;
    animation: bk-dialog-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
  }
  @keyframes bk-dialog-in {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .dialog__head {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 1rem 1.25rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .dialog__icon {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .dialog__title {
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    flex: 1;
  }
  .dialog__close {
    width: 26px;
    height: 26px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
  }
  .dialog__close:hover {
    color: var(--text-primary);
  }
  .dialog__body {
    padding: 1.25rem;
    display: flex;
    flex-direction: column;
    gap: 0.875rem;
  }
  .dialog__desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.5;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .drop-zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
    padding: 1.75rem 1rem;
    background: var(--surface-subtle);
    border: 1.5px dashed var(--border-strong);
    border-radius: var(--radius-md);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-secondary);
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .drop-zone:hover {
    border-color: var(--brand-border);
    color: var(--brand);
  }
  .drop-zone__hint {
    font-size: 0.75rem;
    font-weight: 400;
    color: var(--text-muted);
  }
  .file-chip {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.75rem 0.875rem;
    background: var(--brand-subtle);
    border: 1.5px solid var(--brand-border);
    border-radius: var(--radius-md);
  }
  .file-chip__text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1;
    min-width: 0;
  }
  .file-chip__name {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .file-chip__size {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }
  .file-chip__change {
    background: none;
    border: none;
    color: var(--brand);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
    flex-shrink: 0;
  }
  .inline-error {
    font-size: 0.8125rem;
    color: var(--error);
    padding: 0.5rem 0.75rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
  }
  .dialog__footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.5rem;
    padding: 0.875rem 1.25rem;
    border-top: 1px solid var(--border);
    background: var(--surface-subtle);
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
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.5rem 1.125rem;
    background: var(--brand);
    color: #fff;
    border: none;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    font-family: var(--font-sans);
  }
  .btn-primary:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-primary:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
  .spin-xs {
    width: 12px;
    height: 12px;
    border: 1.5px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: bk-spin 0.6s linear infinite;
    flex-shrink: 0;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  @keyframes bk-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
