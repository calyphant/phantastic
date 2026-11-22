<script lang="ts">
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { statusEntry, type StatusKind } from "./status.ts";
  import { TONE_CLASS } from "./tone.ts";

  let {
    kind,
    value,
  }: {
    kind: StatusKind;
    /** As the API sent it. A value this build does not know renders as unknown. */
    value: string | null | undefined;
  } = $props();

  const entry = $derived(value == null ? null : statusEntry(kind, value));
</script>

{#if entry}
  {@const Icon = entry.icon}
  <Badge variant="outline" data-slot="status-badge" class={cn(TONE_CLASS[entry.tone])}>
    <Icon aria-hidden="true" class={cn(entry.spin && "animate-spin motion-reduce:animate-none")} />
    {entry.label()}
  </Badge>
{:else}
  <Unknown reason={value == null ? m.status_not_reported() : m.status_unrecognised({ value })} />
{/if}
