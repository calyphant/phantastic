import "../../../routes/layout.css";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Home from "../../../routes/(site)/+page.svelte";
import { SITE_CHAPTERS, SITE_DOMAINS } from "./domains.ts";
import { reveal } from "./reveal.ts";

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

  it("offers no link to a domain page or sign-up page this build does not have", async () => {
    const { container } = render(Home);
    // The domain pages and /register are later slices; until they land the page links nowhere
    // but its own sections.
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["#security"]);
  });

  it.each(["light", "dark"])("passes axe in %s mode", async (mode) => {
    if (mode === "dark") document.documentElement.classList.add("dark");
    const { container } = render(Home);
    await expectNoAxeViolations(container);
  });
});

describe("reveal", () => {
  it("holds an element back until it is in view, then shows it", async () => {
    const above = document.createElement("div");
    above.style.height = "300vh";
    const node = document.createElement("p");
    node.textContent = "later";
    document.body.appendChild(above);
    document.body.appendChild(node);
    const cleanup = reveal(120)(node);

    expect(node.dataset.reveal).toBe("pending");
    expect(node.style.getPropertyValue("--reveal-delay")).toBe("120ms");
    node.scrollIntoView();
    await expect.poll(() => node.dataset.reveal).toBe("shown");

    if (typeof cleanup === "function") cleanup();
    above.remove();
    node.remove();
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
