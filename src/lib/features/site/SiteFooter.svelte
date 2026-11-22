<script lang="ts">
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import { SITE_CHAPTERS } from "./domains.ts";
  import Logo from "./Logo.svelte";

  const home = localizeHref("/");
  const year = new Date().getFullYear();
</script>

<footer class="border-t">
  <div class="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-[2fr_1fr_1fr] sm:px-6">
    <div>
      <a href={home} class="inline-flex items-center gap-2 font-semibold tracking-tight">
        <Logo class="h-[22px] w-5" />{m.app_name()}
      </a>
      <p class="mt-3 max-w-xs text-[13px] text-text-secondary">{m.site_footer_tagline()}</p>
    </div>
    <div>
      <h2 class="text-[13px] font-medium">{m.site_footer_product()}</h2>
      <ul class="mt-4 space-y-2.5 text-[13px]">
        {#each SITE_CHAPTERS as chapter (chapter.id)}
          <li>
            <a href="{home}#{chapter.id}" class="text-text-secondary hover:text-foreground"
              >{chapter.title()}</a
            >
          </li>
        {/each}
      </ul>
    </div>
    <div>
      <h2 class="text-[13px] font-medium">{m.site_footer_trust()}</h2>
      <ul class="mt-4 space-y-2.5 text-[13px]">
        <li>
          <a href="{home}#security" class="text-text-secondary hover:text-foreground"
            >{m.site_nav_security()}</a
          >
        </li>
      </ul>
    </div>
  </div>
  <div class="mx-auto max-w-6xl px-4 pb-10 text-[13px] text-text-secondary sm:px-6">
    {m.site_footer_rights({ year })}
  </div>
</footer>
