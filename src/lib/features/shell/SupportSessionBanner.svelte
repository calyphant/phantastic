<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { closeSupportSession } from "#lib/api/index.ts";
  import Countdown from "#lib/components/countdown/Countdown.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import { useBanners } from "./banners.svelte.ts";
  import { pageExists, pathOf } from "./routes.ts";

  // The staff member's own support session (support.md): which ticket, how long is left, and a way
  // to end it so the workspace is not left with an open session until it times out.

  let { ticket, secondsRemaining }: { ticket: string; secondsRemaining: number } = $props();

  const banners = useBanners();
  const receivedAt = Date.now();
  const sessionHref = pageExists("/admin/support/session")
    ? pathOf("/admin/support/session", {})
    : null;
  let ending = $state(false);
  let failed = $state(false);

  async function end() {
    if (ending) return;
    ending = true;
    failed = false;
    try {
      await closeSupportSession();
      await invalidateAll();
    } catch {
      failed = true;
    } finally {
      ending = false;
    }
  }

  $effect(() => {
    return banners?.register({
      id: `support:${ticket}`,
      kind: "staff_support_session",
      tone: "info",
      title: m.banner_support_title({ ticket }),
      description: failed ? m.banner_support_end_failed() : undefined,
      dismissible: false,
      actions,
    });
  });
</script>

{#snippet actions()}
  <span class="text-xs text-muted-foreground">
    {m.banner_ends_in()}
    <Countdown
      source={{ expiresInSeconds: secondsRemaining }}
      {receivedAt}
      onExpire={() => void invalidateAll()}
    />
  </span>
  {#if sessionHref}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
    <a href={sessionHref} class="text-sm font-medium underline underline-offset-4">
      {m.banner_support_open()}
    </a>
  {/if}
  <Button size="sm" variant="outline" disabled={ending} onclick={end}>
    {m.banner_support_end()}
  </Button>
{/snippet}
