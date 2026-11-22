<script lang="ts">
  import type { Snippet } from "svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.ts";
  import { m } from "#paraglide/messages.js";
  import type { NavSection } from "./nav.ts";

  // The sidebar for one level of the console (F1): a rail of icons when collapsed on a wide
  // screen, a drawer below the tablet breakpoint. Choosing an entry in the drawer closes it, so
  // the page it opens is not hidden behind it.

  let {
    sections,
    header,
  }: {
    sections: NavSection[];
    /** What sits above the entries: the area's name, a way back, a switcher. */
    header?: Snippet;
  } = $props();

  const sidebar = Sidebar.useSidebar();
</script>

<Sidebar.Root collapsible="icon">
  <!-- One landmark around the header and the entries: the header's way back and switchers are
       navigation too, and content outside every landmark is lost to landmark navigation (axe
       `region`). -->
  <nav aria-label={m.shell_navigation()} class="contents">
    {#if header}
      <Sidebar.Header>{@render header()}</Sidebar.Header>
    {/if}
    <Sidebar.Content>
      {#each sections as section (section.id)}
        <Sidebar.Group>
          {#if section.label}
            <Sidebar.GroupLabel>{section.label}</Sidebar.GroupLabel>
          {/if}
          <Sidebar.Menu>
            {#each section.items as item (item.id)}
              <Sidebar.MenuItem>
                <Sidebar.MenuButton isActive={item.current} tooltipContent={item.label}>
                  {#snippet child({ props })}
                    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
                    <a
                      {...props}
                      href={item.href}
                      aria-current={item.current ? "page" : undefined}
                      onclick={() => sidebar.setOpenMobile(false)}
                    >
                      <item.icon aria-hidden="true" />
                      <span>{item.label}</span>
                    </a>
                  {/snippet}
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
            {/each}
          </Sidebar.Menu>
        </Sidebar.Group>
      {/each}
    </Sidebar.Content>
  </nav>
</Sidebar.Root>
