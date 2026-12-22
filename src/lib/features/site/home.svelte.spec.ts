import "../../../routes/layout.css";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { m } from "#paraglide/messages.js";
import Home from "../../../routes/(site)/+page.svelte";
import { domainHref, SITE_CHAPTERS, SITE_DOMAINS } from "./domains.ts";
import CountUp from "./CountUp.svelte";
import { reveal } from "./reveal.ts";
import { SITE_REVIEWS } from "./reviews.ts";

afterEach(() => {
  document.documentElement.classList.remove("dark");
  vi.restoreAllMocks();
});

describe("home page", () => {
  it("tells the domains in the agreed sequence, two to a chapter", async () => {
    render(Home);
    const names = new Set(SITE_DOMAINS.map((domain) => domain.name()));
    const told = page
      .getByRole("heading", { level: 3 })
      .all()
      .map((heading) => heading.element().textContent?.trim() ?? "")
      .filter((text) => names.has(text));
    expect(told).toEqual(SITE_DOMAINS.map((domain) => domain.name()));
    expect(SITE_CHAPTERS.flatMap((chapter) => chapter.domains)).toEqual(SITE_DOMAINS);
  });

  it("links each domain to its page, and to sign-up and sign-in now that they exist", async () => {
    const { container } = render(Home);
    // The calls to action appear once the pages are in the build (Phase 1.1): in the hero and
    // again at the close.
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "#security",
      "/register",
      "/login",
      ...SITE_DOMAINS.map((domain) => `/product/${domain.id}`),
      "/product/security",
      "/register",
      "/login",
    ]);
    expect(SITE_DOMAINS.map(domainHref)).toEqual(SITE_DOMAINS.map((d) => `/product/${d.id}`));
  });

  it("carries the customers' words, in English on every locale", async () => {
    render(Home);
    for (const review of SITE_REVIEWS) {
      const quote = page.getByText(review.quote, { exact: false });
      await expect.element(quote).toBeInTheDocument();
      expect(quote.element().closest("figure")?.getAttribute("lang")).toBe("en");
      await expect.element(page.getByText(review.name, { exact: true })).toBeInTheDocument();
    }
  });

  it("opens one answer at a time in the questions", async () => {
    render(Home);
    const safe = page.getByRole("button", { name: m.home_faq_safe_q() });
    const card = page.getByRole("button", { name: m.home_faq_card_q() });
    await safe.click();
    await expect.element(safe).toHaveAttribute("aria-expanded", "true");
    await expect.element(page.getByText(m.home_faq_safe_a())).toBeVisible();
    await card.click();
    await expect.element(card).toHaveAttribute("aria-expanded", "true");
    await expect.element(safe).toHaveAttribute("aria-expanded", "false");
  });

  it.each(["light", "dark"])("passes axe in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(Home);
    await expectNoAxeViolations(container);
  });
});

describe("reveal", () => {
  it("holds an element back until it is in view, then shows it", () => {
    let notify: ((entries: IntersectionObserverEntry[]) => void) | undefined;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
          notify = callback;
        }
        observe = observe;
        disconnect = disconnect;
        unobserve = vi.fn();
        takeRecords = () => [];
        root = null;
        rootMargin = "";
        thresholds = [];
      }
    );
    const node = document.createElement("p");
    node.textContent = "later";
    document.body.appendChild(node);
    const cleanup = reveal(120)(node);
    try {
      expect(node.dataset.reveal).toBe("pending");
      expect(node.style.getPropertyValue("--reveal-delay")).toBe("120ms");
      expect(observe).toHaveBeenCalledWith(node);
      notify?.([{ isIntersecting: false } as IntersectionObserverEntry]);
      expect(node.dataset.reveal).toBe("pending");
      notify?.([{ isIntersecting: true } as IntersectionObserverEntry]);
      expect(node.dataset.reveal).toBe("shown");
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (typeof cleanup === "function") cleanup();
      vi.unstubAllGlobals();
      node.remove();
    }
  });

  it("leaves the element alone when the reader asked for reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const node = document.createElement("p");
    document.body.appendChild(node);
    reveal()(node);
    expect(node.dataset.reveal).toBeUndefined();
    node.remove();
  });
});

describe("CountUp", () => {
  it("renders the final number when the reader asked for reduced motion", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    render(CountUp, { value: 1284, render: (formatted: string) => `${formatted} rows` });
    await expect.element(page.getByText("1,284 rows")).toBeVisible();
  });

  it("counts up to the final number once it is in view", async () => {
    render(CountUp, {
      value: 50,
      durationMs: 200,
      render: (formatted: string) => `${formatted} rows`,
    });
    await expect.element(page.getByText("50 rows")).toBeVisible();
  });
});
