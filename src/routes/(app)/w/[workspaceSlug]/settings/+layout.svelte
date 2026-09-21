<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";
  import BackLink from "$lib/components/ui/BackLink.svelte";

  let { children }: { children: Snippet } = $props();

  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);
  const hubHref = $derived(`/w/${slug}/settings`);
  // The hub (+page.svelte) and the billing subtree (billing/+layout.svelte)
  // own their navigation — this shell only back-links leaf sections up to hub.
  const isHub = $derived(currentPath === hubHref || currentPath === `${hubHref}/`);
  const isBillingSubtree = $derived(
    currentPath === `${hubHref}/billing` || currentPath.startsWith(`${hubHref}/billing/`)
  );
  const showBackLink = $derived(!isHub && !isBillingSubtree);
</script>

<div class="settings-shell">
  {#if showBackLink}
    <div class="settings-shell__back">
      <BackLink href={hubHref} label="Settings" />
    </div>
  {/if}
  {@render children()}
</div>

<style>
  .settings-shell {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }

  .settings-shell__back {
    max-width: 900px;
    margin: 0 auto;
    padding: 2rem 1.5rem 0;
    width: 100%;
    box-sizing: border-box;
  }
</style>
