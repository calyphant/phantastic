<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "#lib/utils.ts";
  import Content from "./tooltip-content.svelte";
  import Provider from "./tooltip-provider.svelte";
  import Trigger from "./tooltip-trigger.svelte";
  import Root from "./tooltip.svelte";

  // Keyboard-reachable tooltip wrapper for disabled controls, timestamps, and status indicators.
  // Mounts Tooltip.Root only while `text` is present so an inactive tooltip never intercepts
  // Escape (`hidden-tooltip-swallows-escape.md`).

  let {
    text,
    focusable = true,
    class: className,
    children,
  }: {
    text?: string | null;
    /** Set tabindex="0" on the wrapper when wrapping disabled controls or non-interactive text. */
    focusable?: boolean;
    class?: string;
    children: Snippet;
  } = $props();
</script>

{#if text}
  <Provider delayDuration={200}>
    <Root>
      <Trigger>
        {#snippet child({ props })}
          <!-- svelte-ignore a11y_no_noninteractive_tabindex (disabled controls and timestamps cannot receive focus directly; the wrapper makes the tooltip keyboard-reachable) -->
          <span
            {...props}
            tabindex={focusable ? 0 : undefined}
            class={cn("inline-flex items-center", className)}
          >
            {@render children()}
          </span>
        {/snippet}
      </Trigger>
      <Content>{text}</Content>
    </Root>
  </Provider>
{:else}
  {@render children()}
{/if}
