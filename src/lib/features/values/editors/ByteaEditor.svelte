<script lang="ts" module>
  /** About 750 KiB: what fits the 1 MiB body once base64 has grown it by a third. */
  export const BYTEA_FILE_LIMIT = 750 * 1024;
</script>

<script lang="ts">
  import DownloadIcon from "@lucide/svelte/icons/download";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { formatBytes } from "#lib/domain/format/quantity.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // `bytea` (task 33): its size, a download of the value held, and a replacement read from a file
  // as base64. A whole request is capped at 1 MiB and base64 adds a third, so a file over about
  // 750 KiB is refused before it is read at all.

  let {
    value = $bindable(""),
    id,
    label,
    describedby,
    disabled = false,
    filename = "value.bin",
  }: {
    value?: string;
    id: string;
    label: string;
    describedby?: string;
    disabled?: boolean;
    /** The name the download is saved as. */
    filename?: string;
  } = $props();

  let input = $state<HTMLInputElement>();
  let refusal = $state<string | null>(null);

  const bytes = $derived(
    value
      ? Math.max(0, Math.floor((value.length * 3) / 4) - (value.match(/=+$/)?.[0].length ?? 0))
      : 0
  );
  const size = $derived(formatBytes(bytes, getLocale()));

  function download() {
    const raw = atob(value);
    const data = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) data[i] = raw.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    // The link has been followed; the object URL is not needed past this turn.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function replace(event: Event & { currentTarget: HTMLInputElement }) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > BYTEA_FILE_LIMIT) {
      refusal = m.field_bytea_too_large();
      return;
    }
    refusal = null;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      value = result.slice(result.indexOf(",") + 1);
    };
    reader.readAsDataURL(file);
  }
</script>

<div class="flex flex-col gap-1.5" role="group" aria-label={label} aria-describedby={describedby}>
  <div class="flex flex-wrap items-center gap-2">
    <span class="font-mono text-xs text-text-secondary" data-testid="bytea-size"
      >{value ? size : m.field_bytea_empty()}</span
    >
    <Button type="button" variant="outline" size="sm" onclick={download} disabled={!value}>
      <DownloadIcon aria-hidden="true" />{m.field_bytea_download()}
    </Button>
    <Button type="button" variant="outline" size="sm" onclick={() => input?.click()} {disabled}>
      <UploadIcon aria-hidden="true" />{m.field_bytea_replace()}
    </Button>
    <input
      bind:this={input}
      {id}
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-label={m.field_bytea_replace()}
      onchange={replace}
    />
  </div>
  {#if refusal}<p role="alert" class="text-xs text-destructive">{refusal}</p>{/if}
</div>
