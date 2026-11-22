<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import type { Snippet } from "svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { PresentedError } from "#lib/features/errors/present.ts";
  import { m } from "#paraglide/messages.js";

  let {
    error,
    onRetry,
    actions,
  }: {
    /** The output of `presentError`; this component never reads a raw status (F4). */
    error: PresentedError;
    /** Offered only when the error says a second read may pass. */
    onRetry?: () => void;
    /** Next steps the area can name, such as "Upgrade" for a plan refusal. */
    actions?: Snippet;
  } = $props();

  const lines = $derived.by((): string[] => {
    switch (error.kind) {
      case "session-ended":
        return [m.error_session_ended()];
      case "fields":
        return error.form;
      default:
        return [error.message];
    }
  });

  const canRetry = $derived(error.kind === "failed" && error.retry && onRetry !== undefined);
</script>

<Alert.Root variant="destructive" data-slot="error-state">
  <CircleAlertIcon aria-hidden="true" />
  <Alert.Title>{lines[0]}</Alert.Title>
  {#if lines.length > 1 || canRetry || actions || error.requestId}
    <Alert.Description>
      {#if lines.length > 1}
        <ul class="list-disc pl-4">
          {#each lines.slice(1) as line, index (index)}
            <li>{line}</li>
          {/each}
        </ul>
      {/if}
      {#if canRetry || actions}
        <div class="mt-2 flex flex-wrap gap-2">
          {#if canRetry}
            <Button variant="outline" size="sm" onclick={onRetry}>{m.state_retry()}</Button>
          {/if}
          {@render actions?.()}
        </div>
      {/if}
      {#if error.requestId}
        <!-- Support finds the request by this id; the server's own text is never shown (F4). -->
        <details class="mt-2 text-xs text-muted-foreground">
          <summary class="cursor-pointer">{m.error_details()}</summary>
          <p class="mt-1">
            {m.error_request_id()} <code class="font-mono select-all">{error.requestId}</code>
          </p>
        </details>
      {/if}
    </Alert.Description>
  {/if}
</Alert.Root>
