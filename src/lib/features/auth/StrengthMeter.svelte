<script lang="ts">
  import type { StrengthLevel } from "#lib/domain/password/strength.ts";
  import { m } from "#paraglide/messages.js";

  // Four segments and a word. The word is the signal for assistive technology and for anyone who
  // cannot tell the colours apart (C29); the colour is extra.
  let { level, id }: { level: StrengthLevel; id: string } = $props();

  const LABELS = {
    1: m.auth_strength_1,
    2: m.auth_strength_2,
    3: m.auth_strength_3,
    4: m.auth_strength_4,
  } as const;
  const TONE = {
    1: "bg-destructive text-destructive",
    2: "bg-warning text-foreground",
    3: "bg-info text-foreground",
    4: "bg-success text-foreground",
  } as const;

  const label = $derived(level === 0 ? "" : LABELS[level]());
  const fill = $derived(level === 0 ? "" : TONE[level].split(" ")[0]);
</script>

<div class="flex items-center gap-3" data-testid="strength">
  <div
    {id}
    role="meter"
    aria-label={m.auth_strength_label()}
    aria-valuemin={0}
    aria-valuemax={4}
    aria-valuenow={level}
    aria-valuetext={label || undefined}
    class="grid flex-1 grid-cols-4 gap-1.5"
  >
    {#each [1, 2, 3, 4] as segment (segment)}
      <span
        class={[
          "h-1.5 rounded-full transition-colors duration-(--duration-base)",
          level >= segment ? fill : "bg-border-strong/60",
        ]}
      ></span>
    {/each}
  </div>
  <span class="min-w-12 text-right text-xs font-medium text-text-secondary" aria-hidden="true"
    >{label}</span
  >
  <span class="sr-only" aria-live="polite">{label}</span>
</div>
