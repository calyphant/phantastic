<script lang="ts">
  import type { SslMode } from "#lib/api/index.ts";
  import * as RadioGroup from "#lib/components/ui/radio-group/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { m } from "#paraglide/messages.js";
  import { isSslMode, sslModeLabel } from "../labels.ts";

  // `SSL_MODE_UNSPECIFIED` (task 21): the URL names no `sslmode` and the server picks none for the
  // person. The recommendation is the body's `recommended_sslmode`, never a hard-coded string; the
  // chosen mode goes into both the URL and `acknowledged_sslmode`, which must match.

  let {
    recommended,
    busy,
    onchoose,
    oncancel,
  }: {
    recommended: string | null;
    busy: boolean;
    onchoose: (mode: SslMode) => void;
    oncancel: () => void;
  } = $props();

  const id = $props.id();
  const MODES: readonly SslMode[] = [
    "verify-full",
    "verify-ca",
    "require",
    "prefer",
    "allow",
    "disable",
  ];
  const ordered = $derived(
    recommended && isSslMode(recommended)
      ? [recommended, ...MODES.filter((mode) => mode !== recommended)]
      : MODES
  );
  // svelte-ignore state_referenced_locally
  let choice = $state<string>(recommended && isSslMode(recommended) ? recommended : "");
</script>

<section
  class="flex flex-col gap-3 rounded-xl border border-warning-border bg-warning-subtle p-4"
  aria-labelledby="{id}-title"
  data-testid="ssl-mode-choice"
>
  <h2 id="{id}-title" class="font-medium">{m.conn_choice_title()}</h2>
  <p class="text-sm">{m.conn_choice_lead()}</p>
  <RadioGroup.Root bind:value={choice} class="flex flex-col gap-2" aria-labelledby="{id}-title">
    {#each ordered as mode (mode)}
      <div class="flex items-center gap-2">
        <RadioGroup.Item value={mode} id="{id}-{mode}" />
        <Label for="{id}-{mode}" class="font-normal">
          {sslModeLabel(mode)}
          <span class="font-mono text-xs text-text-secondary">({mode})</span>
          {#if mode === recommended}
            <span class="text-xs font-medium text-success" data-testid="recommended">
              {m.conn_choice_recommended()}
            </span>
          {/if}
        </Label>
      </div>
    {/each}
  </RadioGroup.Root>
  <div class="flex gap-2">
    <Button
      disabled={busy || !isSslMode(choice)}
      onclick={() => isSslMode(choice) && onchoose(choice)}
      data-testid="choose-mode"
    >
      {m.conn_choice_save()}
    </Button>
    <Button variant="ghost" disabled={busy} onclick={oncancel}>{m.confirm_cancel()}</Button>
  </div>
</section>
