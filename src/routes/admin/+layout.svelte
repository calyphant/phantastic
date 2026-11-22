<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import { page } from "$app/state";
  import AppShell from "#lib/features/shell/AppShell.svelte";
  import ImpersonationBanner from "#lib/features/shell/ImpersonationBanner.svelte";
  import { navFor } from "#lib/features/shell/nav.ts";
  import OfflineBanner from "#lib/features/shell/OfflineBanner.svelte";
  import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
  import SupportSessionBanner from "#lib/features/shell/SupportSessionBanner.svelte";
  import { pageTitle } from "#lib/features/shell/title.ts";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // The staff console (F1). The support session has its own sidebar, with a way back.

  let { data, children }: LayoutProps = $props();

  const inSession = $derived(page.route.id?.startsWith("/admin/support/session") ?? false);
  const sections = $derived(
    navFor(inSession ? "support_session" : "admin", {
      params: {},
      access: null,
      current: page.route.id,
    })
  );
  const here = $derived(sections.flatMap((s) => s.items).find((item) => item.current));
  const adminHref = pageExists("/admin") ? pathOf("/admin", {}) : null;
  const area = $derived(inSession ? m.shell_support_session() : m.shell_staff_console());
</script>

<svelte:head>
  <title>{pageTitle(here?.label, area)}</title>
</svelte:head>

<AppShell
  {sections}
  crumbs={[{ label: area }, ...(here ? [{ label: here.label }] : [])]}
  account={{ name: data.staff.full_name, email: data.staff.email, staff: true }}
>
  {#snippet sidebarHeader()}
    {#if inSession && adminHref}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
      <a
        href={adminHref}
        class="flex items-center gap-2 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <ArrowLeftIcon class="size-4" aria-hidden="true" />
        <span class="truncate group-data-[collapsible=icon]:hidden">{m.shell_back_to_staff()}</span>
      </a>
    {/if}
    <p class="truncate px-2 py-1 font-semibold group-data-[collapsible=icon]:hidden">{area}</p>
  {/snippet}
  {#snippet sources()}
    {#if data.impersonation}
      <ImpersonationBanner
        name={data.impersonation.name}
        expiresAt={data.impersonation.expiresAt}
        serverNow={data.impersonation.serverNow}
      />
    {/if}
    {#if data.supportSession}
      <SupportSessionBanner
        ticket={data.supportSession.ticket}
        secondsRemaining={data.supportSession.secondsRemaining}
      />
    {/if}
    <OfflineBanner />
  {/snippet}
  {@render children()}
</AppShell>
