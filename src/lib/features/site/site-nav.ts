import { pageExists, pathOf } from "#lib/features/shell/routes.ts";
import { localizeHref } from "#paraglide/runtime.js";
import {
  domainHref,
  PRICING_PAGE,
  PRODUCT_PAGE,
  SECURITY_DOMAIN,
  SITE_DOMAINS,
  type SiteDomain,
} from "./domains.ts";

// The links the site header offers, worked out once for the desktop menu and the mobile sheet.
// Each is gated on its page existing (F1, no 404s); without the product pages, Product falls back
// to the home page's chapters and Security to the home page's security section.

export interface SiteNav {
  /** The product index, or `null` when this build has none. */
  all: string | null;
  /** The eight domains that have a page. */
  domains: readonly { domain: SiteDomain; href: string }[];
  security: string;
  pricing: string | null;
  /** Where Product leads when there is no index to open. */
  productFallback: string;
}

export function siteNav(): SiteNav {
  const home = localizeHref("/");
  return {
    all: pageExists(PRODUCT_PAGE) ? pathOf(PRODUCT_PAGE, {}) : null,
    domains: SITE_DOMAINS.flatMap((domain) => {
      const href = domainHref(domain);
      return href ? [{ domain, href }] : [];
    }),
    security: domainHref(SECURITY_DOMAIN) ?? `${home}#security`,
    pricing: pageExists(PRICING_PAGE) ? pathOf(PRICING_PAGE, {}) : null,
    productFallback: `${home}#structure`,
  };
}
