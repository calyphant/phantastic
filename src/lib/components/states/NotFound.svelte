<script lang="ts">
  import SearchXIcon from "@lucide/svelte/icons/search-x";
  import { buttonVariants } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import EmptyState from "./EmptyState.svelte";

  let {
    message = m.error_not_found(),
    href,
    linkLabel,
  }: {
    message?: string;
    /** Where to go instead, such as the list the missing item belonged to. */
    href?: string;
    linkLabel?: string;
  } = $props();
</script>

<EmptyState title={m.state_not_found()} description={message} icon={SearchXIcon}>
  {#snippet action()}
    {#if href && linkLabel}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the caller resolves it -->
      <a {href} data-slot="button" class={buttonVariants({ variant: "outline", size: "sm" })}
        >{linkLabel}</a
      >
    {/if}
  {/snippet}
</EmptyState>
