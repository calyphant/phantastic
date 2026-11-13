<script lang="ts">
  import { page } from "$app/state";
  import { m } from "#paraglide/messages.js";
  import { getLocale, locales, localizeHref } from "#paraglide/runtime.js";
  import { localeOptions } from "#lib/locale.ts";

  // Plain links, not buttons: each locale has its own URL, so it works without JavaScript, can be
  // indexed, and `hreflang` tells assistive technology the language of the destination.
  // `data-sveltekit-reload` makes the next page a full load so `<html lang>` and every server
  // rendered string switch together.
  const options = $derived(localeOptions(locales, getLocale()));
  const target = $derived(page.url.pathname + page.url.search);
</script>

<nav aria-label={m.locale_switcher_label()} class="inline-flex gap-1 rounded-lg border p-1">
  {#each options as option (option.locale)}
    <a
      href={localizeHref(target, { locale: option.locale as (typeof locales)[number] })}
      hreflang={option.locale}
      lang={option.locale}
      aria-current={option.current ? "true" : undefined}
      data-sveltekit-reload
      class="rounded-md px-3 py-1 text-sm aria-[current=true]:bg-primary aria-[current=true]:text-primary-foreground"
    >
      {option.name}
    </a>
  {/each}
</nav>
