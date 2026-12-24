<script lang="ts">
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import LayoutGridIcon from "@lucide/svelte/icons/layout-grid";
  import * as NavigationMenu from "#lib/components/ui/navigation-menu/index.ts";
  import { navigationMenuTriggerStyle } from "#lib/components/ui/navigation-menu/navigation-menu-trigger.svelte";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { SECURITY_DOMAIN } from "./domains.ts";
  import { siteNav } from "./site-nav.ts";

  // The header's product menu. It opens on hover like the sites people know, and also on click,
  // Enter and the arrow keys, because bits-ui's navigation menu carries the keyboard model and the
  // `aria-expanded` state. The links come from `siteNav`, shared with the mobile sheet.
  const { all, domains, security, pricing, productFallback } = siteNav();

  const plain =
    "rounded-lg px-2.5 text-[13px] py-1.5 text-text-secondary transition-colors hover:text-foreground";
</script>

<NavigationMenu.Root viewport={false} aria-label={m.site_nav_label()}>
  <NavigationMenu.List class="gap-1 text-[13px]">
    {#if all}
      <!-- The item drops its own positioning so the panel hangs from the whole nav's right edge:
           from the trigger, a wide panel would run off the side of the page. -->
      <NavigationMenu.Item value="product" class="static">
        <NavigationMenu.Trigger
          class={cn(
            navigationMenuTriggerStyle(),
            "h-8 bg-transparent text-[13px] font-normal text-text-secondary hover:text-foreground data-open:text-foreground"
          )}
        >
          {m.site_nav_product()}
        </NavigationMenu.Trigger>
        <!-- Positioned unconditionally: SiteHeader shows this from sm: (640px), below the md:
             breakpoint where the base primitive adds absolute, so in-flow expansion would push the
             trigger off the pointer and fire pointerleave right after open. -->
        <NavigationMenu.Content class="absolute right-0 left-auto w-auto p-0">
          <div class="grid w-[min(92vw,720px)] grid-cols-[220px_1fr]">
            <!-- The way to everything comes first, set apart from the eight it leads to, with
                 security under it: it runs through every domain rather than being one. -->
            <div class="m-2 flex flex-col gap-1">
              <NavigationMenu.Link
                href={all}
                class="group flex flex-1 flex-col items-start justify-between gap-6 rounded-md border bg-surface-subtle p-4 hover:bg-muted"
              >
                <LayoutGridIcon class="size-4 text-text-secondary" aria-hidden="true" />
                <span>
                  <span class="flex items-center gap-1 text-[13px] font-medium">
                    {m.site_menu_all()}
                    <ArrowRightIcon
                      class="size-3.5 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                  <span class="mt-1 block text-[12px] leading-snug text-text-secondary">
                    {m.site_menu_all_body()}
                  </span>
                </span>
              </NavigationMenu.Link>
              <NavigationMenu.Link href={security} class="items-start gap-3 p-2.5">
                <span class="grid size-7 shrink-0 place-items-center rounded-md border bg-surface">
                  <SECURITY_DOMAIN.icon class="size-3.5 text-text-secondary" aria-hidden="true" />
                </span>
                <span class="min-w-0">
                  <span class="block text-[13px] font-medium">{SECURITY_DOMAIN.name()}</span>
                  <span class="mt-0.5 block text-[12px] leading-snug text-text-secondary">
                    {SECURITY_DOMAIN.headline()}
                  </span>
                </span>
              </NavigationMenu.Link>
            </div>
            <ul class="grid grid-cols-2 gap-0.5 p-2 pl-0">
              {#each domains as { domain, href } (domain.id)}
                <li>
                  <NavigationMenu.Link {href} class="items-start gap-3 p-2.5">
                    <span
                      class="grid size-7 shrink-0 place-items-center rounded-md border bg-surface"
                    >
                      <domain.icon class="size-3.5 text-text-secondary" aria-hidden="true" />
                    </span>
                    <span class="min-w-0">
                      <span class="block text-[13px] font-medium">{domain.name()}</span>
                      <span class="mt-0.5 block text-[12px] leading-snug text-text-secondary">
                        {domain.headline()}
                      </span>
                    </span>
                  </NavigationMenu.Link>
                </li>
              {/each}
            </ul>
          </div>
        </NavigationMenu.Content>
      </NavigationMenu.Item>
    {:else}
      <NavigationMenu.Item>
        <NavigationMenu.Link href={productFallback} class={plain}
          >{m.site_nav_product()}</NavigationMenu.Link
        >
      </NavigationMenu.Item>
    {/if}
    {#if pricing}
      <NavigationMenu.Item>
        <NavigationMenu.Link href={pricing} class={plain}
          >{m.site_nav_pricing()}</NavigationMenu.Link
        >
      </NavigationMenu.Item>
    {/if}
    <NavigationMenu.Item>
      <NavigationMenu.Link href={security} class={plain}
        >{m.site_nav_security()}</NavigationMenu.Link
      >
    </NavigationMenu.Item>
  </NavigationMenu.List>
</NavigationMenu.Root>
