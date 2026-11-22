<script lang="ts">
  import { createQuery } from "@tanstack/svelte-query";
  import { page } from "$app/state";
  import { preferencesQuery } from "#lib/features/account/queries.ts";
  import { applyTheme } from "#lib/features/account/theme.svelte.ts";
  import AppShell from "#lib/features/shell/AppShell.svelte";
  import ImpersonationBanner from "#lib/features/shell/ImpersonationBanner.svelte";
  import { navFor } from "#lib/features/shell/nav.ts";
  import OfflineBanner from "#lib/features/shell/OfflineBanner.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // The account area (F1): workspaces, notifications and the person's own settings.

  let { data, children }: LayoutProps = $props();

  const sections = $derived(
    navFor("account", { params: {}, access: null, current: page.route.id })
  );
  const here = $derived(sections.flatMap((s) => s.items).find((item) => item.current));

  // The person's theme preference wins over a choice stored on this device (task 35). Queries
  // run only in the browser, so the server render keeps the device's own theme script.
  const prefs = createQuery(() => preferencesQuery());
  let appliedTheme: string | null = null;
  $effect(() => {
    const theme = prefs.data?.theme;
    if (!theme || theme === appliedTheme) return;
    appliedTheme = theme;
    applyTheme(theme);
  });
</script>

<svelte:head>
  <title>{pageTitle(here?.label, m.nav_group_account())}</title>
</svelte:head>

<AppShell
  {sections}
  crumbs={[{ label: m.nav_group_account() }, ...(here ? [{ label: here.label }] : [])]}
  account={{
    name: data.user.full_name,
    email: data.user.email,
    // The staff console is the staff member's own; while viewing as someone, this is them.
    staff: Boolean(data.user.is_superadmin) && data.impersonation === null,
    self: data.impersonation === null,
  }}
>
  {#snippet sidebarHeader()}
    <p class="truncate px-2 py-1 font-semibold">{m.app_name()}</p>
  {/snippet}
  {#snippet sources()}
    {#if data.impersonation}
      <ImpersonationBanner
        name={data.user.full_name || data.user.email}
        expiresAt={data.impersonation.expiresAt}
        serverNow={data.impersonation.serverNow}
      />
    {/if}
    <OfflineBanner />
  {/snippet}
  {@render children()}
</AppShell>
