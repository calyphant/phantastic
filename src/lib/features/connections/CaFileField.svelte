<script lang="ts">
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { m } from "#paraglide/messages.js";
  import { pemProblem, PEM_MAX_BYTES } from "./pem.ts";

  // A `.pem` or `.crt` read as text and size-checked before anything is sent (D4, task 34). The
  // PEM goes to the caller and nowhere else: not a log, a key or the page address (D16).

  let {
    id,
    error = null,
    disabled = false,
    onpem,
  }: {
    id: string;
    /** The server's answer about the file (413, an invalid or refused PEM), shown on the field. */
    error?: string | null;
    disabled?: boolean;
    /** The file's text, or `null` when the choice was cleared or refused. */
    onpem: (pem: string | null) => void;
  } = $props();

  let input = $state<HTMLInputElement | null>(null);
  let local = $state<string | null>(null);
  const shown = $derived(local ?? error);

  async function pick(event: Event) {
    local = null;
    const file = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    if (!file) return onpem(null);
    if (file.size > PEM_MAX_BYTES) {
      local = m.conn_ca_too_large();
      return onpem(null);
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      // The file went away or cannot be read after it was chosen (C47).
      local = m.conn_ca_read_failed();
      return onpem(null);
    }
    const problem = pemProblem(text);
    if (problem) {
      local = problem === "too_large" ? m.conn_ca_too_large() : m.conn_ca_too_small();
      return onpem(null);
    }
    onpem(text);
  }

  /** Forget the chosen file, after a save or when the field is hidden. */
  export function clear() {
    if (input) input.value = "";
    local = null;
  }
</script>

<div class="flex flex-col gap-1.5">
  <Label for={id}>{m.conn_ca_file()}</Label>
  <Input
    bind:ref={input}
    {id}
    type="file"
    accept=".pem,.crt,application/x-pem-file,application/x-x509-ca-cert"
    onchange={pick}
    {disabled}
    aria-invalid={shown ? true : undefined}
    aria-describedby={shown ? `${id}-error` : `${id}-hint`}
    data-testid="ca-file"
  />
  {#if shown}
    <p id="{id}-error" role="alert" class="text-xs text-destructive" data-testid="ca-error">
      {shown}
    </p>
  {:else}
    <p id="{id}-hint" class="text-xs text-text-secondary">{m.conn_ca_file_hint()}</p>
  {/if}
</div>
