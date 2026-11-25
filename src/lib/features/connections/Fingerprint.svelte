<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import { shortFingerprint } from "./labels.ts";

  // A CA fingerprint (D6): `sha256:` and 12 hex characters on screen, the whole value to copy. It
  // is not secret, only long.

  let { value }: { value: string } = $props();
  let copied = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
      clearTimeout(timer);
      timer = setTimeout(() => (copied = false), 2000);
    } catch {
      // The browser refused the clipboard; the short form stays on screen.
    }
  }
</script>

<span class="inline-flex items-center gap-1">
  <code class="font-mono text-xs" data-testid="fingerprint">{shortFingerprint(value)}</code>
  <Button size="icon-xs" variant="ghost" onclick={copy} aria-label={m.conn_fingerprint_copy()}>
    {#if copied}<CheckIcon aria-hidden="true" />{:else}<CopyIcon aria-hidden="true" />{/if}
  </Button>
</span>
