<script lang="ts">
  import InfoIcon from "@lucide/svelte/icons/info";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import type { Snippet } from "svelte";
  import type { SslAdvisory } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { advisoryLabel, severityLabel } from "./labels.ts";

  // The TLS advisory (task 22): non-blocking, coloured by severity (`warning` amber, `info` blue)
  // from the tokens, with the server's `message` and `recommended_action` shown as sent. An
  // unknown `code` or `severity` still shows the message, on a neutral banner (connections.md).

  let { advisory, action }: { advisory: SslAdvisory; action?: Snippet } = $props();

  const tone = $derived(
    advisory.severity === "warning"
      ? "warning"
      : advisory.severity === "info"
        ? "progress"
        : "neutral"
  );
  const title = $derived(advisoryLabel(advisory.code) ?? m.conn_advisory_generic());
  const severity = $derived(severityLabel(advisory.severity));
  const Icon = $derived(advisory.severity === "warning" ? ShieldAlertIcon : InfoIcon);
</script>

<div
  role="note"
  class={cn("flex flex-col gap-2 rounded-lg border p-3 text-sm", TONE_CLASS[tone])}
  data-testid="ssl-advisory"
  data-severity={advisory.severity}
>
  <p class="flex items-center gap-2 font-medium">
    <Icon class="size-4 shrink-0" aria-hidden="true" />
    {#if severity}<span class="sr-only">{severity}:</span>{/if}
    {title}
  </p>
  <p>{advisory.message}</p>
  <p class="text-text-secondary">{advisory.recommended_action}</p>
  {#if action}<div>{@render action()}</div>{/if}
</div>
