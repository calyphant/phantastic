<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as HoverCard from "#lib/components/ui/hover-card/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { riskEntry } from "./risk.ts";
  import { TONE_CLASS } from "./tone.ts";

  let {
    level,
    reasons = [],
  }: {
    /** `risk_level` as the API sent it. Missing or unknown is shown as risky (C48). */
    level: string | null | undefined;
    /** `risk_reasons`, in the server's words, shown in the card. */
    reasons?: readonly string[] | null;
  } = $props();

  const risk = $derived(riskEntry(level));
  // What the card lists: the server's reasons, and a note when the level was not classified.
  const lines = $derived([...(reasons ?? []), ...(risk.classified ? [] : [m.risk_unclassified()])]);
</script>

{#snippet badge()}
  {@const Icon = risk.entry.icon}
  <Badge
    variant="outline"
    data-slot="risk-badge"
    class={cn(TONE_CLASS[risk.entry.tone], lines.length > 0 && "cursor-help")}
  >
    <Icon aria-hidden="true" />
    {risk.entry.label()}
  </Badge>
{/snippet}

{#if lines.length === 0}
  {@render badge()}
{:else}
  <HoverCard.Root openDelay={200} closeDelay={100}>
    <!-- A button, so the reasons open from the keyboard and on touch, not only on hover. -->
    <HoverCard.Trigger>
      {#snippet child({ props })}
        <button
          type="button"
          {...props}
          class="rounded-4xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {@render badge()}
          <span class="sr-only">{m.risk_reasons_hint()}</span>
        </button>
      {/snippet}
    </HoverCard.Trigger>
    <HoverCard.Content>
      <p class="mb-1 font-medium">{m.risk_reasons()}</p>
      <ul class="list-disc pl-4">
        {#each lines as line, index (index)}
          <li>{line}</li>
        {/each}
      </ul>
    </HoverCard.Content>
  </HoverCard.Root>
{/if}
