<script lang="ts">
  import { page } from "$app/state";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import type { AccessContext } from "#lib/domain/access/can.ts";
  import { navFor } from "#lib/features/shell/nav.ts";
  import { m } from "#paraglide/messages.js";
  import type { LayoutProps } from "./$types";

  // The settings tabs (task 35): each shown when its page exists and `can()` allows it, from the
  // one nav table, so a later phase's tab appears in the change that adds its page.

  let { data, children }: LayoutProps = $props();

  const access = $derived<AccessContext>({ role: data.role, guest: data.access === "guest" });
  const tabs = $derived(
    navFor("workspace_settings", {
      params: { workspaceId: data.workspaceId },
      access,
      current: page.route.id,
    }).flatMap((section) => section.items)
  );
</script>

<PageHeader title={m.settings_title()} />

<nav aria-label={m.settings_nav_label()} class="mb-6 overflow-x-auto border-b">
  <ul class="flex gap-1">
    {#each tabs as tab (tab.id)}
      <li>
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
        <a
          href={tab.href}
          aria-current={tab.current ? "page" : undefined}
          class={[
            "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap",
            tab.current
              ? "border-primary font-medium text-foreground"
              : "border-transparent text-text-secondary hover:text-foreground",
          ]}
        >
          <tab.icon class="size-4" aria-hidden="true" />
          {tab.label}
        </a>
      </li>
    {/each}
  </ul>
</nav>

<div class="flex max-w-3xl flex-col gap-6">
  {@render children()}
</div>
