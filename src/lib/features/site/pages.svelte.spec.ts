import "../../../routes/layout.css";
import type { ComponentProps } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { m } from "#paraglide/messages.js";
import DomainPage from "../../../routes/(site)/product/[domain]/+page.svelte";
import ProductPage from "../../../routes/(site)/product/+page.svelte";
import PricingPage from "../../../routes/(site)/pricing/+page.svelte";
import PrivacyPage from "../../../routes/(site)/privacy/+page.svelte";
import TermsPage from "../../../routes/(site)/terms/+page.svelte";
import { findDomain, PRODUCT_DOMAINS, SITE_DOMAINS } from "./domains.ts";
import { PRIVACY, TERMS } from "./legal/legal.ts";
import { COMPARISON, SITE_PLANS } from "./pricing.ts";
import ProductMenu from "./ProductMenu.svelte";
import SiteHeader from "./SiteHeader.svelte";
import { VISUALS } from "./visuals/index.ts";

// The site pages beyond the home page: the product menu, the product index, each domain's page,
// pricing and the legal pages. Each passes axe in both themes, because the site is the first
// thing a visitor sees and contrast is checked even inside decorative mocks.

afterEach(() => document.documentElement.classList.remove("dark"));

type DomainProps = ComponentProps<typeof DomainPage>;
const domainProps = (domain: string) => ({ data: { notice: null, domain } }) as DomainProps;

describe("product menu", () => {
  it("opens on hover with a way to everything and every domain, each with its icon", async () => {
    render(ProductMenu);
    await userEvent.hover(page.getByRole("button", { name: m.site_nav_product() }));
    await expect.element(page.getByRole("link", { name: m.site_menu_all() })).toBeVisible();
    for (const domain of PRODUCT_DOMAINS) {
      const link = page.getByRole("link", { name: domain.name(), exact: false }).first();
      await expect.element(link).toHaveAttribute("href", `/product/${domain.id}`);
      expect(link.element().querySelector("svg")).not.toBeNull();
    }
  });

  it("opens from the keyboard too", async () => {
    render(ProductMenu);
    const trigger = page.getByRole("button", { name: m.site_nav_product() });
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it.each(["light", "dark"])("passes axe open in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(ProductMenu);
    await page.getByRole("button", { name: m.site_nav_product() }).click();
    await expect.element(page.getByRole("link", { name: m.site_menu_all() })).toBeVisible();
    // Contrast read mid-fade is the fade's, not the menu's: wait until the menu settles opaque.
    await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
    await expect
      .poll(() => {
        const menu = container.querySelector('[data-slot="navigation-menu-content"]');
        return menu ? getComputedStyle(menu).opacity : null;
      })
      .toBe("1");
    await expectNoAxeViolations(container);
  });
});

describe("mobile menu", () => {
  it("opens from the header on a phone and unfolds the product list", async () => {
    await page.viewport(390, 844);
    render(SiteHeader);
    await page.getByRole("button", { name: m.site_menu_open() }).click();
    const sheet = page.getByRole("dialog");
    await expect.element(sheet).toBeVisible();
    await expect
      .element(sheet.getByRole("link", { name: m.site_nav_pricing() }))
      .toHaveAttribute("href", "/pricing");
    await sheet.getByRole("button", { name: m.site_nav_product() }).click();
    await expect
      .element(sheet.getByRole("link", { name: m.site_menu_all() }))
      .toHaveAttribute("href", "/product");
    for (const domain of PRODUCT_DOMAINS) {
      await expect
        .element(sheet.getByRole("link", { name: domain.name(), exact: true }).first())
        .toHaveAttribute("href", `/product/${domain.id}`);
    }
  });

  it("closes when a link is followed", async () => {
    await page.viewport(390, 844);
    render(SiteHeader);
    await page.getByRole("button", { name: m.site_menu_open() }).click();
    const link = page.getByRole("dialog").getByRole("link", { name: m.site_nav_pricing() });
    link.element().addEventListener("click", (event) => event.preventDefault(), { once: true });
    await link.click();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  it.each(["light", "dark"])("passes axe open in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    await page.viewport(390, 844);
    render(SiteHeader);
    await page.getByRole("button", { name: m.site_menu_open() }).click();
    await page.getByRole("dialog").getByRole("button", { name: m.site_nav_product() }).click();
    await Promise.allSettled(document.getAnimations().map((animation) => animation.finished));
    await expectNoAxeViolations(document.body);
  });
});

describe("product index", () => {
  it("lists every domain and links each to its page", async () => {
    const { container } = render(ProductPage);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(PRODUCT_DOMAINS.map((domain) => `/product/${domain.id}`));
  });

  it.each(["light", "dark"])("passes axe in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(ProductPage);
    await expectNoAxeViolations(container);
  });
});

describe("domain page", () => {
  it.each(PRODUCT_DOMAINS.map((domain) => domain.id))(
    "tells %s's points in order, three to six of them",
    async (id) => {
      const domain = findDomain(id)!;
      render(DomainPage, domainProps(id));
      await expect
        .element(page.getByRole("heading", { level: 1, name: domain.heading() }))
        .toBeVisible();
      const told = page
        .getByRole("heading", { level: 3 })
        .all()
        .map((heading) => heading.element().textContent?.trim());
      expect(told).toEqual(domain.points.map((point) => point.title()));
      expect(told.length).toBeGreaterThanOrEqual(["migrations", "monitoring"].includes(id) ? 4 : 3);
      expect(told.length).toBeLessThanOrEqual(6);
    }
  );

  it("marks the points that need a plan, and only those", async () => {
    render(DomainPage, domainProps("monitoring"));
    const badge = page.getByText(m.product_plan_business(), { exact: true });
    await expect.element(badge.first()).toBeVisible();
    expect(badge.all()).toHaveLength(2);
  });

  it("moves the rail's mark to the point the reader scrolled to", async () => {
    // The rail shows from the md breakpoint up.
    await page.viewport(1280, 900);
    render(DomainPage, domainProps("schema"));
    const rail = page.getByRole("navigation", { name: m.product_points_nav() });
    const first = rail.getByRole("link", { name: m.usp_s1_title() });
    const last = rail.getByRole("link", { name: m.usp_s6_title() });
    await expect.element(first).toHaveAttribute("aria-current", "location");
    document.getElementById("s6")!.scrollIntoView({ block: "center" });
    await expect.element(last).toHaveAttribute("aria-current", "location");
    await expect.element(first).not.toHaveAttribute("aria-current");
  });

  it("leads on to the next domain, and from the last back to the first", async () => {
    render(DomainPage, domainProps("security"));
    const next = page.getByRole("link", { name: new RegExp(SITE_DOMAINS[0].name()) }).last();
    await expect.element(next).toHaveAttribute("href", `/product/${SITE_DOMAINS[0].id}`);
  });

  it("has an illustration of its own for every domain", () => {
    expect(Object.keys(VISUALS).sort()).toEqual(PRODUCT_DOMAINS.map((d) => d.id).sort());
    expect(new Set(Object.values(VISUALS)).size).toBe(PRODUCT_DOMAINS.length);
  });

  it.each(
    PRODUCT_DOMAINS.flatMap((domain) => [
      [domain.id, "light"],
      [domain.id, "dark"],
    ])
  )("%s passes axe in %s mode", async (id, mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(DomainPage, domainProps(id));
    await expectNoAxeViolations(container);
  });
});

describe("pricing page", () => {
  it("shows every plan in order with its price, and switches currency", async () => {
    render(PricingPage);
    const names = page
      .getByRole("list")
      .first()
      .getByRole("heading", { level: 2 })
      .all()
      .map((heading) => heading.element().textContent?.trim());
    expect(names).toEqual(SITE_PLANS.map((plan) => plan.name()));
    await expect.element(page.getByText("$39", { exact: true }).first()).toBeVisible();
    await expect.element(page.getByText("$149", { exact: true }).first()).toBeVisible();
    await expect.element(page.getByText("From $499", { exact: true }).first()).toBeVisible();

    await page.getByRole("radio", { name: "NGN" }).click();
    await expect.element(page.getByText("₦46,800", { exact: true }).first()).toBeVisible();
    await expect.element(page.getByText("₦178,800", { exact: true }).first()).toBeVisible();
    expect(page.getByText("$39", { exact: true }).all()).toHaveLength(0);
  });

  it("says what each plan adds to the one before it", async () => {
    render(PricingPage);
    for (const plan of SITE_PLANS) {
      for (const highlight of plan.highlights) {
        await expect.element(page.getByText(highlight(), { exact: true })).toBeInTheDocument();
      }
    }
  });

  it("keeps the full comparison folded away until the reader opens it", async () => {
    const { container } = render(PricingPage);
    // In the page from the start, so crawlers and find-in-page reach it, but not shown.
    const folded = container.querySelector("table");
    expect(folded).not.toBeNull();
    expect(folded?.checkVisibility()).toBe(false);

    await page.getByText(m.pricing_compare_toggle()).click();
    const table = page.getByRole("table");
    await expect.element(table).toBeVisible();
    for (const row of COMPARISON.flatMap((group) => group.rows)) {
      await expect
        .element(table.getByRole("rowheader", { name: row.label(), exact: true }))
        .toBeVisible();
    }
    expect(table.getByText(m.pricing_included()).all().length).toBeGreaterThan(0);
    expect(table.getByText(m.pricing_not_included()).all().length).toBeGreaterThan(0);
  });

  it.each(["light", "dark"])("passes axe in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(PricingPage);
    container.querySelector("details")?.setAttribute("open", "");
    await expectNoAxeViolations(container);
  });
});

describe("legal pages", () => {
  it.each([
    ["privacy", PrivacyPage, PRIVACY.en, m.privacy_heading()],
    ["terms", TermsPage, TERMS.en, m.terms_heading()],
  ] as const)("%s shows every section with a contents entry", async (_, Page, doc, heading) => {
    // The contents column shows from the md breakpoint up.
    await page.viewport(1280, 900);
    render(Page);
    await expect.element(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    const contents = page.getByRole("navigation", { name: m.legal_contents() });
    for (const section of doc.sections) {
      await expect
        .element(contents.getByRole("link", { name: section.heading }))
        .toHaveAttribute("href", `#${section.id}`);
      await expect
        .element(page.getByRole("heading", { level: 2, name: section.heading }))
        .toBeInTheDocument();
    }
  });

  it("carries no em dash in either language", () => {
    expect(JSON.stringify([PRIVACY, TERMS])).not.toContain("—");
  });

  it.each(["light", "dark"])("passes axe in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(PrivacyPage);
    await expectNoAxeViolations(container);
  });
});
