<script lang="ts">
  import LayoutGridIcon from "@lucide/svelte/icons/layout-grid";
  import MenuIcon from "@lucide/svelte/icons/menu";
  import * as Accordion from "#lib/components/ui/accordion/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Sheet from "#lib/components/ui/sheet/index.ts";
  import { m } from "#paraglide/messages.js";
  import { SECURITY_DOMAIN } from "./domains.ts";
  import { siteNav } from "./site-nav.ts";

  // The header's menu below the `sm` breakpoint, where the inline nav does not fit: a sheet from
  // the right with Product folded into a list that opens in place. Following any link closes the
  // sheet, so the page it lands on is not left covered.
  let { signIn, signUp }: { signIn: string | null; signUp: string | null } = $props();

  const { all, domains, security, pricing, productFallback } = siteNav();
  let open = $state(false);
  const close = () => (open = false);

  const row = "flex items-center gap-3 rounded-md px-2 py-2.5 text-[14px] hover:bg-muted";
</script>

<Sheet.Root bind:open>
  <Sheet.Trigger>
    {#snippet child({ props })}
      <Button variant="ghost" size="icon-sm" aria-label={m.site_menu_open()} {...props}>
        <MenuIcon aria-hidden="true" />
      </Button>
    {/snippet}
  </Sheet.Trigger>
  <Sheet.Content side="right" class="w-[85vw] max-w-sm gap-0 p-0">
    <Sheet.Header class="border-b px-5 py-4">
      <Sheet.Title class="text-[15px]">{m.site_menu_title()}</Sheet.Title>
    </Sheet.Header>
    <nav aria-label={m.site_nav_label()} class="flex-1 overflow-y-auto px-3 py-3">
      {#if all}
        <Accordion.Root type="single">
          <Accordion.Item value="product" class="border-b-0">
            <Accordion.Trigger class="px-2 py-2.5 text-[14px] font-normal hover:no-underline">
              {m.site_nav_product()}
            </Accordion.Trigger>
            <Accordion.Content class="pb-2">
              <ul class="ml-2 border-l pl-2 [&_a]:no-underline">
                <li>
                  <a href={all} class={row} onclick={close}>
                    <LayoutGridIcon class="size-4 text-text-secondary" aria-hidden="true" />
                    {m.site_menu_all()}
                  </a>
                </li>
                {#each [...domains, { domain: SECURITY_DOMAIN, href: security }] as { domain, href } (domain.id)}
                  <li>
                    <a {href} class={row} onclick={close}>
                      <domain.icon class="size-4 text-text-secondary" aria-hidden="true" />
                      {domain.name()}
                    </a>
                  </li>
                {/each}
              </ul>
            </Accordion.Content>
          </Accordion.Item>
        </Accordion.Root>
      {:else}
        <a href={productFallback} class={row} onclick={close}>{m.site_nav_product()}</a>
      {/if}
      {#if pricing}
        <a href={pricing} class={row} onclick={close}>{m.site_nav_pricing()}</a>
      {/if}
      <a href={security} class={row} onclick={close}>{m.site_nav_security()}</a>
    </nav>
    {#if signIn || signUp}
      <div class="flex flex-col gap-2 border-t p-4">
        {#if signUp}<Button href={signUp} onclick={close}>{m.site_get_started()}</Button>{/if}
        {#if signIn}
          <Button href={signIn} variant="outline" onclick={close}>{m.site_sign_in()}</Button>
        {/if}
      </div>
    {/if}
  </Sheet.Content>
</Sheet.Root>
