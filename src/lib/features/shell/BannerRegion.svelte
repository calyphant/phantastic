<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import InfoIcon from "@lucide/svelte/icons/info";
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import XIcon from "@lucide/svelte/icons/x";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import type { BannerStack } from "./banners.svelte.ts";

  // The banners under the header, most serious first (F1). Each is a status region, not an alert:
  // a banner describes a lasting state, and announcing every one on arrival would drown the page.

  let { stack }: { stack: BannerStack } = $props();

  const ICONS = { info: InfoIcon, warning: TriangleAlertIcon, danger: CircleAlertIcon };
  const TONES = {
    info: "border-info-border bg-info-subtle *:data-[slot=banner-icon]:text-info",
    warning: "border-warning-border bg-warning-subtle *:data-[slot=banner-icon]:text-warning",
    danger: "border-error-border bg-error-subtle *:data-[slot=banner-icon]:text-destructive",
  };
</script>

{#if stack.visible.length > 0}
  <section aria-label={m.shell_banners()} class="grid gap-px border-b" data-slot="banner-region">
    {#each stack.visible as banner (banner.id)}
      {@const Icon = ICONS[banner.tone]}
      <div
        role="status"
        data-banner={banner.kind}
        class="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 px-4 py-2 text-sm {TONES[
          banner.tone
        ]}"
      >
        <Icon data-slot="banner-icon" class="size-4 shrink-0" aria-hidden="true" />
        <p class="min-w-0 flex-1">
          <span class="font-medium">{banner.title}</span>
          {#if banner.description}
            <span class="text-muted-foreground">{banner.description}</span>
          {/if}
        </p>
        {#if banner.actions}
          <div class="flex items-center gap-2">{@render banner.actions()}</div>
        {/if}
        {#if banner.dismissible}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.shell_banner_dismiss({ title: banner.title })}
            onclick={() => stack.dismiss(banner.id)}
          >
            <XIcon aria-hidden="true" />
          </Button>
        {/if}
      </div>
    {/each}
  </section>
{/if}
