<script lang="ts">
  import type { SslMode } from "#lib/api/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import CaFileField from "../CaFileField.svelte";
  import { isSslMode, sslModeLabel } from "../labels.ts";

  // `SSL_VERIFY_FULL_FAILED` (task 20, D4): each choice is a fresh, explicit test. The fallbacks
  // are the server's `available_fallbacks`, `require` last and quieter. A mode this build does not
  // know is left out: it could not be written into the URL, so a button for it would do nothing
  // (C24). "Add a CA bundle" is the owner's; anyone else is told to ask the owner.

  let {
    fallbacks,
    caSupported,
    owner,
    busy,
    caError,
    onfallback,
    onca,
  }: {
    fallbacks: readonly string[];
    caSupported: boolean;
    owner: boolean;
    busy: boolean;
    caError: string | null;
    /** Retry with the mode written into the URL field. */
    onfallback: (mode: SslMode) => void;
    /** Retry with `verify-full` and this PEM. */
    onca: (pem: string) => void;
  } = $props();

  const id = $props.id();
  let pem = $state<string | null>(null);
  let adding = $state(false);

  const ordered = $derived(
    [...new Set(fallbacks)]
      .filter(isSslMode)
      .sort((a, b) => Number(a === "require") - Number(b === "require"))
  );
  const explain = (mode: SslMode) =>
    mode === "verify-ca"
      ? m.conn_fallback_verify_ca()
      : mode === "require"
        ? m.conn_fallback_require()
        : m.conn_fallback_other();
</script>

<div class="flex flex-col gap-3 border-t pt-3" data-testid="tls-fallback">
  <p class="text-sm font-medium">{m.conn_fallback_title()}</p>
  {#if ordered.length > 0}
    <ul class="flex flex-col gap-2">
      {#each ordered as mode (mode)}
        <li class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <Button
            size="sm"
            variant={mode === "require" ? "ghost" : "outline"}
            disabled={busy}
            onclick={() => onfallback(mode)}
            data-testid="fallback-{mode}"
          >
            {m.conn_fallback_retry({ mode: sslModeLabel(mode) ?? mode })}
          </Button>
          <span class="text-xs text-text-secondary">{explain(mode)}</span>
        </li>
      {/each}
    </ul>
  {/if}
  {#if caSupported}
    {#if owner}
      {#if !adding}
        <div>
          <Button size="sm" variant="outline" onclick={() => (adding = true)} data-testid="add-ca">
            {m.conn_fallback_add_ca()}
          </Button>
        </div>
      {:else}
        <div class="flex flex-col gap-2 rounded-lg border p-3">
          <p class="text-xs text-text-secondary">{m.conn_fallback_add_ca_lead()}</p>
          <CaFileField
            id="{id}-ca"
            error={caError}
            disabled={busy}
            onpem={(next) => (pem = next)}
          />
          <div>
            <Button
              size="sm"
              disabled={busy || pem === null}
              onclick={() => pem && onca(pem)}
              data-testid="test-with-ca"
            >
              {m.conn_fallback_test_with_ca()}
            </Button>
          </div>
        </div>
      {/if}
    {:else}
      <p class="text-sm text-text-secondary" data-testid="ask-owner">{m.conn_ca_ask_owner()}</p>
    {/if}
  {/if}
</div>
