<script lang="ts">
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { localizeHref } from "#paraglide/runtime.js";
  import {
    domainHref,
    PRICING_PAGE,
    PRIVACY_PAGE,
    PRODUCT_PAGE,
    SECURITY_DOMAIN,
    SITE_CHAPTERS,
    SITE_DOMAINS,
    TERMS_PAGE,
  } from "./domains.ts";
  import Logo from "./Logo.svelte";

  // Every link is gated on its page existing (F1, no 404s). Without the domain pages the product
  // column falls back to the home page's chapters.
  const link = (route: RouteId) => (pageExists(route) ? pathOf(route, {}) : null);
  const home = localizeHref("/");
  const year = new Date().getFullYear();

  const product = [
    ...[link(PRODUCT_PAGE)].flatMap((href) => (href ? [{ href, label: m.product_all }] : [])),
    ...SITE_DOMAINS.flatMap((domain) => {
      const href = domainHref(domain);
      return href ? [{ href, label: domain.name }] : [];
    }),
  ];
  const chapters = SITE_CHAPTERS.map((chapter) => ({
    href: `${home}#${chapter.id}`,
    label: chapter.title,
  }));
  const trust = [
    { href: domainHref(SECURITY_DOMAIN) ?? `${home}#security`, label: m.site_nav_security },
    ...[link(PRICING_PAGE)].flatMap((href) => (href ? [{ href, label: m.site_nav_pricing }] : [])),
  ];
  const legal = [
    { route: PRIVACY_PAGE, label: m.site_nav_privacy },
    { route: TERMS_PAGE, label: m.site_nav_terms },
  ].flatMap(({ route, label }) => {
    const href = link(route);
    return href ? [{ href, label }] : [];
  });

  const columns = [
    { id: "product", title: m.site_footer_product, links: product.length ? product : chapters },
    { id: "trust", title: m.site_footer_trust, links: trust },
    { id: "legal", title: m.site_footer_legal, links: legal },
  ].filter((column) => column.links.length > 0);
</script>

<footer class="border-t">
  <div class="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-[2fr_1fr_1fr_1fr] sm:px-6">
    <div>
      <a href={home} class="inline-flex items-center gap-2 font-semibold tracking-tight">
        <Logo class="h-[22px] w-5" />{m.app_name()}
      </a>
      <p class="mt-3 max-w-xs text-[13px] text-text-secondary">{m.site_footer_tagline()}</p>
    </div>
    {#each columns as column (column.id)}
      <div>
        <h2 class="text-[13px] font-medium">{column.title()}</h2>
        <ul class="mt-4 space-y-2.5 text-[13px]">
          {#each column.links as item (item.href)}
            <li>
              <a href={item.href} class="text-text-secondary hover:text-foreground"
                >{item.label()}</a
              >
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  </div>
  <div class="mx-auto max-w-6xl px-4 pb-10 text-[13px] text-text-secondary sm:px-6">
    {m.site_footer_rights({ year })}
  </div>
</footer>
