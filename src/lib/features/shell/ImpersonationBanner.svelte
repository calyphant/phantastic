<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { stopImpersonation } from "#lib/api/index.ts";
  import Countdown from "#lib/components/countdown/Countdown.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import { useBanners } from "./banners.svelte.ts";

  // "Viewing as" (admin.md: a persistent read-only banner that says when the view ends). It cannot
  // be dismissed while the view lasts. When the time runs out, or the staff member stops, the page
  // reloads its data, which the server then answers as the staff member.

  let { name, expiresAt, serverNow }: { name: string; expiresAt: string; serverNow: string } =
    $props();

  const banners = useBanners();
  let stopping = $state(false);
  let failed = $state(false);

  async function stop() {
    if (stopping) return;
    stopping = true;
    failed = false;
    try {
      await stopImpersonation();
      await invalidateAll();
    } catch {
      failed = true;
    } finally {
      stopping = false;
    }
  }

  $effect(() => {
    return banners?.register({
      id: `impersonation:${expiresAt}`,
      kind: "impersonation",
      tone: "warning",
      title: m.banner_impersonation_title({ name }),
      description: failed ? m.banner_impersonation_stop_failed() : m.banner_impersonation_body(),
      dismissible: false,
      actions,
    });
  });
</script>

{#snippet actions()}
  <span class="text-xs text-muted-foreground">
    {m.banner_ends_in()}
    <Countdown source={{ expiresAt, serverNow }} onExpire={() => void invalidateAll()} />
  </span>
  <Button size="sm" variant="outline" disabled={stopping} onclick={stop}>
    {m.banner_impersonation_stop()}
  </Button>
{/snippet}
