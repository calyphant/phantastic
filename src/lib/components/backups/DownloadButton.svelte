<script lang="ts">
  import { createCalyphantApi, type BackupsApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";

  interface Props {
    api?: BackupsApi;
    connectionId: string;
    backupId: string;
    part?: number;
    label?: string;
    variant?: "outline" | "ghost";
  }

  let {
    api,
    connectionId,
    backupId,
    part = 1,
    label = `backup-${backupId.slice(0, 8)}`,
    variant = "outline",
  }: Props = $props();

  const client: BackupsApi = $derived(
    api ?? createCalyphantApi({ getAccessToken: () => readAccessToken() }).engine.backups
  );

  let downloading = $state(false);
  let controller: AbortController | null = null;

  function filenameFromDisposition(header: string | null, fallback: string): string {
    if (!header) return fallback;
    const match = /filename="([^"]+)"/.exec(header) ?? /filename=([^;]+)/.exec(header);
    const name = (match?.[1] ?? fallback).trim();
    return name || fallback;
  }

  async function download() {
    if (downloading) return;
    downloading = true;
    controller?.abort();
    controller = new AbortController();
    try {
      // One request, then branch on Content-Type per the contract: JSON carries
      // a presigned URL, gzip IS the bytes (proxied-stream mode). This avoids a
      // double egress charge from probing one shape before fetching the other.
      const res = await client.downloadBackupBytes(
        connectionId,
        backupId,
        part,
        undefined,
        controller.signal
      );
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok) {
        if (res.status === 402) {
          toast.error(
            "Egress quota exceeded",
            "This download counts against monthly egress. Delete old backups or upgrade."
          );
        } else if (res.status === 404) {
          toast.error("Backup not found", "It may have been deleted or expired.");
        } else {
          const scoped = workspaceScopedStatusMessage(res.status);
          if (scoped) toast.error(scoped.title, scoped.message);
          else toast.error("Download failed", `Server returned ${res.status}.`);
        }
        return;
      }
      if (contentType.includes("application/json")) {
        const body = (await res.json()) as { url?: string };
        if (!body.url) {
          toast.error("Download failed", "Server returned an empty download URL.");
          return;
        }
        const a = document.createElement("a");
        a.href = body.url;
        a.target = "_blank";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast.success("Download started", `Part ${part}`);
        return;
      }
      const blob = await res.blob();
      const name = filenameFromDisposition(
        res.headers.get("content-disposition"),
        `${label}-part${part}.gz`
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Download started", name);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      toast.error("Download failed", "Network error.");
    } finally {
      downloading = false;
      controller = null;
    }
  }
</script>

<button
  type="button"
  class={variant === "ghost" ? "btn-ghost" : "btn-outline"}
  onclick={download}
  disabled={downloading}
  title={downloading ? "Preparing download…" : `Download part ${part}`}
>
  {#if downloading}
    <span class="spin-xs" aria-hidden="true"></span>
    Preparing…
  {:else}
    <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
      <path
        d="M6.5 1.5v7M3.5 6 6.5 9l3-3M1 11.5h11"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    {part > 1 ? `Part ${part}` : "Download"}
  {/if}
</button>

<style>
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
    white-space: nowrap;
  }
  .btn-outline:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .btn-outline:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.4375rem 0.875rem;
    background: none;
    color: var(--text-secondary);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
    white-space: nowrap;
  }
  .btn-ghost:hover:not(:disabled) {
    color: var(--text-primary);
  }
  .spin-xs {
    display: inline-block;
    width: 12px;
    height: 12px;
    border: 1.5px solid var(--border-strong);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: bk-spin 0.6s linear infinite;
  }
  @keyframes bk-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
