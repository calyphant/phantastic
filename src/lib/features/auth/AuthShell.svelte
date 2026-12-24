<script lang="ts">
  import type { Snippet } from "svelte";
  import { m } from "#paraglide/messages.js";

  // The frame every auth page shares, set in the same type and surfaces as the home page so
  // signing in does not feel like arriving on another site: the eyebrow, the heading and lead
  // in the home page's scale, and a card on the same borders and surface tokens.
  let {
    title,
    lead,
    children,
    footer,
  }: {
    title: string;
    lead?: string;
    children: Snippet;
    footer?: Snippet;
  } = $props();
</script>

<section class="relative overflow-hidden">
  <div class="relative mx-auto max-w-md px-4 pt-16 pb-24 sm:px-6 sm:pt-24">
    <p class="font-mono text-[11px] text-text-secondary">
      {m.auth_eyebrow()}
    </p>
    <h1 class="mt-3 text-[28px] leading-[1.1] font-medium tracking-[-0.025em] sm:text-[34px]">
      {title}
    </h1>
    {#if lead}
      <p class="mt-3 text-[15px] text-text-secondary">{lead}</p>
    {/if}
    <div class="mt-8 rounded-xl border bg-surface p-6 shadow-(--elevation-sm) sm:p-7">
      {@render children()}
    </div>
    {#if footer}
      <div class="mt-6 text-center text-[13px] text-text-secondary">
        {@render footer()}
      </div>
    {/if}
  </div>
</section>
