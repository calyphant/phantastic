<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import { page } from "$app/state";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { localeOptions } from "#lib/locale.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale, locales, localizeHref } from "#paraglide/runtime.js";

  // A compact popup button (the macOS pattern): the current language as its code, with the
  // up-down chevron that says "choose one". Each option is still a plain link to the localised
  // URL, with `hreflang` and its own `lang`, and `data-sveltekit-reload` makes it a full load so
  // `<html lang>` and every server-rendered string switch together.
  const options = $derived(localeOptions(locales, getLocale()));
  const current = $derived(options.find((option) => option.current) ?? options[0]);
  const target = $derived(page.url.pathname + page.url.search);
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    aria-label={m.locale_switcher_current({
      code: current.locale.toUpperCase(),
      language: current.name,
    })}
    class="inline-flex h-7 items-center gap-1 rounded-md border bg-surface pr-1 pl-2 text-xs font-semibold tracking-wide shadow-xs outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 data-[state=open]:bg-muted"
  >
    <span lang={current.locale}>{current.locale.toUpperCase()}</span>
    <ChevronsUpDownIcon class="size-3.5 text-muted-foreground" aria-hidden="true" />
  </DropdownMenu.Trigger>
  <DropdownMenu.Content align="end" class="w-44">
    <DropdownMenu.Label class="text-xs text-muted-foreground">
      {m.locale_switcher_label()}
    </DropdownMenu.Label>
    {#each options as option (option.locale)}
      <DropdownMenu.Item>
        {#snippet child({ props })}
          <a
            {...props}
            href={localizeHref(target, { locale: option.locale as (typeof locales)[number] })}
            hreflang={option.locale}
            lang={option.locale}
            aria-current={option.current ? "true" : undefined}
            data-sveltekit-reload
          >
            <span class="w-6 font-mono text-xs text-muted-foreground">
              {option.locale.toUpperCase()}
            </span>
            <span class="flex-1">{option.name}</span>
            {#if option.current}<CheckIcon aria-hidden="true" />{/if}
          </a>
        {/snippet}
      </DropdownMenu.Item>
    {/each}
  </DropdownMenu.Content>
</DropdownMenu.Root>
