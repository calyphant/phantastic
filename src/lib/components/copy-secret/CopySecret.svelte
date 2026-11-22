<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import EyeOffIcon from "@lucide/svelte/icons/eye-off";
  import { toast } from "svelte-sonner";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";

  let {
    value,
    label,
  }: {
    /**
     * The secret. It is shown only after Reveal and goes only to the clipboard: never into a
     * `title`, an `aria-label`, a log, a toast or an error report.
     */
    value: string;
    /** What the secret is, such as "Connection string". */
    label: string;
  } = $props();

  // Revealed for one value only: a new secret (a rotated key) starts masked again.
  let revealedFor = $state<string | null>(null);
  const revealed = $derived(revealedFor === value);
  let copied = $state(false);
  let resetCopied: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(resetCopied));

  // A fixed mask, so its length says nothing about the secret's.
  const MASK = "••••••••••••";

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
      clearTimeout(resetCopied);
      resetCopied = setTimeout(() => (copied = false), 2000);
    } catch {
      // The browser refused (no permission, not focused). The reason is not reported: the
      // call's arguments are the secret.
      toast.error(m.secret_copy_failed());
    }
  }
</script>

<div data-slot="copy-secret" class="flex items-center gap-1">
  <code
    class="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1 font-mono text-sm"
    class:select-all={revealed}
  >
    {#if revealed}{value}{:else}<span aria-hidden="true">{MASK}</span><span class="sr-only"
        >{m.secret_hidden({ label })}</span
      >{/if}
  </code>
  <Button
    variant="ghost"
    size="icon"
    aria-pressed={revealed}
    aria-label={revealed ? m.secret_hide({ label }) : m.secret_reveal({ label })}
    onclick={() => (revealedFor = revealed ? null : value)}
  >
    {#if revealed}<EyeOffIcon aria-hidden="true" />{:else}<EyeIcon aria-hidden="true" />{/if}
  </Button>
  <Button variant="ghost" size="icon" aria-label={m.secret_copy({ label })} onclick={copy}>
    {#if copied}<CheckIcon aria-hidden="true" />{:else}<CopyIcon aria-hidden="true" />{/if}
  </Button>
  <span class="sr-only" aria-live="polite">{copied ? m.secret_copied({ label }) : ""}</span>
</div>
