<script lang="ts">
  import ArrowRightIcon from "@lucide/svelte/icons/arrow-right";
  import { domainHref, SECURITY_DOMAIN, SITE_CHAPTERS } from "#lib/features/site/domains.ts";
  import { reveal } from "#lib/features/site/reveal.ts";
  import SiteMeta from "#lib/features/site/SiteMeta.svelte";
  import { m } from "#paraglide/messages.js";

  // Every domain, told in the home page's chapters so the two pages read in the same order, then
  // security, which runs through all of them.
  const security = domainHref(SECURITY_DOMAIN);
</script>

<SiteMeta title={m.product_title()} description={m.product_description()} />

<section class="mx-auto max-w-6xl px-4 pt-24 pb-16 sm:px-6 sm:pt-36">
  <p class="font-mono text-[11px] tracking-wider text-text-secondary uppercase">
    {m.product_eyebrow()}
  </p>
  <h1
    class="mt-4 max-w-4xl text-[40px] leading-[1.04] font-medium tracking-[-0.035em] text-balance sm:text-[64px]"
  >
    {m.product_heading()}
  </h1>
  <p class="mt-6 max-w-xl text-[17px] text-text-secondary">{m.product_lead()}</p>
</section>

{#each SITE_CHAPTERS as chapter (chapter.id)}
  <section class="border-t" aria-labelledby="chapter-{chapter.id}">
    <div class="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 md:grid-cols-[1fr_2fr] md:gap-16">
      <div {@attach reveal()}>
        <h2 id="chapter-{chapter.id}" class="text-[20px] font-medium tracking-[-0.015em]">
          {chapter.title()}
        </h2>
        <p class="mt-2 max-w-xs text-[14px] text-text-secondary">{chapter.body()}</p>
      </div>
      <ul class="grid gap-4 sm:grid-cols-2">
        {#each chapter.domains as domain, index (domain.id)}
          {@const href = domainHref(domain)}
          <li {@attach reveal(index * 100)}>
            <svelte:element
              this={href ? "a" : "div"}
              {href}
              class="group flex h-full flex-col rounded-xl border bg-surface p-6 transition-colors {href
                ? 'hover:bg-surface-subtle'
                : ''}"
            >
              <span class="grid size-9 place-items-center rounded-lg border bg-surface-subtle">
                <domain.icon class="size-4 text-text-secondary" aria-hidden="true" />
              </span>
              <h3 class="mt-8 text-[15px] font-medium">{domain.name()}</h3>
              <p class="mt-1 text-[14px] font-medium">{domain.headline()}</p>
              <p class="mt-2 text-[13px] leading-relaxed text-text-secondary">{domain.body()}</p>
              {#if href}
                <span
                  class="mt-auto inline-flex items-center gap-1 pt-6 text-[13px] text-text-secondary group-hover:text-foreground"
                  aria-hidden="true"
                >
                  {m.product_open({ domain: domain.name() })}
                  <ArrowRightIcon
                    class="size-3.5 transition-transform group-hover:translate-x-0.5"
                  />
                </span>
              {/if}
            </svelte:element>
          </li>
        {/each}
      </ul>
    </div>
  </section>
{/each}

<section class="border-t" aria-labelledby="chapter-security">
  <div class="mx-auto grid max-w-6xl gap-8 px-4 py-14 sm:px-6 md:grid-cols-[1fr_2fr] md:gap-16">
    <div {@attach reveal()}>
      <h2 id="chapter-security" class="text-[20px] font-medium tracking-[-0.015em]">
        {m.home_security_heading()}
      </h2>
      <p class="mt-2 max-w-xs text-[14px] text-text-secondary">{m.home_security_lead()}</p>
    </div>
    <svelte:element
      this={security ? "a" : "div"}
      href={security}
      class="group flex flex-col rounded-xl border bg-surface p-6 transition-colors {security
        ? 'hover:bg-surface-subtle'
        : ''}"
      {@attach reveal(100)}
    >
      <span class="grid size-9 place-items-center rounded-lg border bg-surface-subtle">
        <SECURITY_DOMAIN.icon class="size-4 text-text-secondary" aria-hidden="true" />
      </span>
      <h3 class="mt-8 text-[15px] font-medium">{SECURITY_DOMAIN.name()}</h3>
      <p class="mt-1 text-[14px] font-medium">{SECURITY_DOMAIN.headline()}</p>
      <p class="mt-2 text-[13px] leading-relaxed text-text-secondary">{SECURITY_DOMAIN.body()}</p>
      {#if security}
        <span
          class="mt-6 inline-flex items-center gap-1 text-[13px] text-text-secondary group-hover:text-foreground"
          aria-hidden="true"
        >
          {m.product_open({ domain: SECURITY_DOMAIN.name() })}
          <ArrowRightIcon class="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </span>
      {/if}
    </svelte:element>
  </div>
</section>
