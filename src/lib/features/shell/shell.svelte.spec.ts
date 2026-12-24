import "../../../routes/layout.css";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import HouseIcon from "@lucide/svelte/icons/house";
import DatabaseIcon from "@lucide/svelte/icons/database";
import {
  readOnlyConnection,
  baselineRequiredConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import { nav } from "#lib/testing/nav.svelte.ts";
import { BannerStack, BANNER_ORDER } from "./banners.svelte.ts";
import type { NavSection } from "./nav.ts";
import { PanelHost } from "./panel.svelte.ts";
import Shell from "./shell.fixture.svelte";

vi.mock("$app/navigation", async () => ({
  goto: (await import("#lib/testing/nav.svelte.ts")).nav.goto,
  invalidateAll: vi.fn(),
}));

// The header's bell reads the unread count as soon as the shell mounts.
beforeEach(() => {
  nav.reset("/w/acme/connections");
  worker.use(
    sessionFresh(),
    handle(op.getUnreadCountApiV1NotificationsUnreadCountGet, () => ({ unread: 3 }))
  );
});

// The shell at the three widths F1 names (validation task 99 runs the same in e2e): a rail on a
// wide screen, a drawer below the tablet breakpoint, a bottom sheet for the panel on a phone.

const sections: NavSection[] = [
  {
    id: "main",
    label: null,
    items: [
      { id: "home", label: "Home", icon: HouseIcon, href: "/w/acme", current: false },
      {
        id: "connections",
        label: "Connections",
        icon: DatabaseIcon,
        href: "/w/acme/connections",
        current: true,
      },
    ],
  },
];

/** Wait for open and close animations, so axe judges colours at rest rather than mid-fade. */
const settled = () => Promise.all(document.getAnimations().map((a) => a.finished));

const panel = () => document.querySelector<HTMLElement>('[data-slot="sidebar"][data-state]');

afterEach(async () => {
  localStorage.removeItem("caly-sidebar");
  await page.viewport(414, 896);
});

describe("AppShell", () => {
  it("is a rail on a wide screen, and remembers being collapsed", async () => {
    await page.viewport(1440, 900);
    const screen = await render(Shell, { sections });
    await expect.poll(() => panel()?.dataset.state).toBe("expanded");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect
      .element(nav.getByRole("link", { name: "Connections" }))
      .toHaveAttribute("aria-current", "page");
    await settled();
    await expectNoAxeViolations(document.body);

    await screen.getByRole("button", { name: "Toggle sidebar" }).click();
    await expect.poll(() => panel()?.dataset.state).toBe("collapsed");
    expect(localStorage.getItem("caly-sidebar")).toBe("rail");
    screen.unmount();

    await render(Shell, { sections });
    await expect.poll(() => panel()?.dataset.state).toBe("collapsed");
  });

  it("is a drawer at 900 px, which closes when an entry is chosen", async () => {
    await page.viewport(900, 800);
    const screen = await render(Shell, { sections });
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Toggle sidebar" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect.element(drawer.getByRole("link", { name: "Home" })).toBeVisible();
    await settled();
    await expectNoAxeViolations(document.body);
    // Stop the link from leaving the test page; the drawer closes on the click itself.
    drawer
      .getByRole("link", { name: "Home" })
      .element()
      .addEventListener("click", (e) => e.preventDefault());
    await drawer.getByRole("link", { name: "Home" }).click();
    await expect.element(drawer).not.toBeInTheDocument();
  });

  it("closes the drawer on the first Escape, with focus on an entry", async () => {
    // A tooltip mounted but hidden in the drawer opened on focus and took the first Escape (archive
    // entry `hidden-tooltip-swallows-escape.md`).
    await page.viewport(900, 800);
    const screen = await render(Shell, { sections });
    await screen.getByRole("button", { name: "Toggle sidebar" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    const home = drawer.getByRole("link", { name: "Home" });
    await expect.element(home).toBeVisible();
    (home.element() as HTMLElement).focus();
    await settled();
    await userEvent.keyboard("{Escape}");
    await expect.element(drawer).not.toBeInTheDocument();
  });

  it("shows only the last crumb on a phone and never scrolls sideways", async () => {
    await page.viewport(390, 844);
    await render(Shell, { sections });
    await expect.element(page.getByRole("heading", { name: "Connections" })).toBeVisible();
    expect(page.getByRole("link", { name: "Acme" }).elements()).toHaveLength(0);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
  });

  it("stacks banners most serious first, and only a dismissible one goes away", async () => {
    await page.viewport(1440, 900);
    await render(Shell, {
      sections,
      connection: { ...baselineRequiredConnection, capabilities: readOnlyConnection.capabilities },
      impersonating: true,
      dismissible: true,
    });
    const region = page.getByRole("region", { name: "Notices" });
    await expect.element(region).toBeVisible();
    const kinds = () =>
      [...document.querySelectorAll<HTMLElement>("[data-banner]")].map((b) => b.dataset.banner);
    await expect
      .poll(kinds)
      .toEqual(["impersonation", "read_only_connection", "baseline_required", "plan_limit"]);
    expect(region.getByRole("button", { name: /Dismiss: Viewing as/ }).elements()).toHaveLength(0);
    expect(region.getByRole("button", { name: /Dismiss: Baseline/ }).elements()).toHaveLength(0);
    await region.getByRole("button", { name: "Dismiss: Plan limit reached." }).click();
    await expect
      .poll(kinds)
      .toEqual(["impersonation", "read_only_connection", "baseline_required"]);
    await settled();
    await expectNoAxeViolations(document.body);
  });

  it("says why a connection is read-only, from the access reason", async () => {
    await page.viewport(1440, 900);
    await render(Shell, { sections, connection: readOnlyConnection });
    const banner = page.getByRole("region", { name: "Notices" }).getByText("read-only standby");
    await expect.element(banner).toBeVisible();
    expect(document.querySelectorAll('[data-banner="access_unverified"]')).toHaveLength(0);
  });

  it("names unverified access apart from read-only, between read-only and a baseline", async () => {
    await page.viewport(1440, 900);
    await render(Shell, {
      sections,
      connection: {
        ...baselineRequiredConnection,
        capabilities: unverifiedConnection.capabilities,
      },
      impersonating: true,
    });
    const region = page.getByRole("region", { name: "Notices" });
    await expect.element(region.getByText("Write access not verified.")).toBeVisible();
    const kinds = () =>
      [...document.querySelectorAll<HTMLElement>("[data-banner]")].map((b) => b.dataset.banner);
    await expect.poll(kinds).toEqual(["impersonation", "access_unverified", "baseline_required"]);
    const order = BANNER_ORDER as readonly string[];
    expect(order.indexOf("access_unverified")).toBe(order.indexOf("read_only_connection") + 1);
    expect(order.indexOf("baseline_required")).toBe(order.indexOf("access_unverified") + 1);
    await settled();
    await expectNoAxeViolations(document.body);
  });

  it("docks the panel beside the page, moves focus into it, and gives it back on close", async () => {
    await page.viewport(1440, 900);
    await render(Shell, { sections });
    const opener = page.getByRole("button", { name: "Open details" });
    await opener.click();
    const aside = page.getByRole("complementary", { name: "Row details" });
    await expect.element(aside).toBeVisible();
    await expect.element(aside.getByRole("heading", { name: "Row details" })).toHaveFocus();
    // Docked, not over the page: the page's own controls stay usable.
    await page.getByRole("button", { name: "After" }).click();
    await settled();
    await expectNoAxeViolations(document.body);
    await aside.getByRole("button", { name: "Close panel" }).click();
    await expect.element(aside).not.toBeInTheDocument();
    await expect.element(opener).toHaveFocus();
  });

  it("asks before replacing a panel with unsaved work, and keeps it when told to", async () => {
    await page.viewport(1440, 900);
    await render(Shell, { sections });
    await page.getByRole("button", { name: "Open editor" }).click();
    await page.getByRole("textbox", { name: "Name" }).fill("draft");
    await page.getByRole("button", { name: "Open details" }).click();
    const ask = page.getByRole("alertdialog", { name: "Discard unsaved changes?" });
    await expect.element(ask).toBeVisible();
    await ask.getByRole("button", { name: "Cancel" }).click();
    await expect.element(page.getByRole("complementary", { name: "Edit row" })).toBeVisible();

    await page.getByRole("button", { name: "Open details" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click();
    await expect.element(page.getByRole("complementary", { name: "Row details" })).toBeVisible();
  });

  it("keeps the panel's content mounted when the window crosses the phone breakpoint", async () => {
    await page.viewport(1440, 900);
    await render(Shell, { sections });
    await page.getByRole("button", { name: "Open note" }).click();
    await page.getByRole("textbox", { name: "Note" }).fill("half typed");
    await page.viewport(390, 844);
    const sheet = page.getByRole("dialog", { name: "Note" });
    await expect.element(sheet.getByRole("textbox", { name: "Note" })).toHaveValue("half typed");
    await page.viewport(1440, 900);
    const aside = page.getByRole("complementary", { name: "Note" });
    await expect.element(aside.getByRole("textbox", { name: "Note" })).toHaveValue("half typed");
  });

  it("is a bottom sheet on a phone", async () => {
    await page.viewport(390, 844);
    await render(Shell, { sections });
    await page.getByRole("button", { name: "Open details" }).click();
    const sheet = page.getByRole("dialog", { name: "Row details" });
    await expect.element(sheet).toBeVisible();
    expect(sheet.element().getAttribute("data-side") ?? sheet.element().className).toMatch(
      /bottom/
    );
    await userEvent.keyboard("{Escape}");
    await expect.element(sheet).not.toBeInTheDocument();
  });

  it("opens the command palette from the header or Ctrl+K, filters, and navigates", async () => {
    await page.viewport(1440, 900);
    const screen = await render(Shell, { sections });

    await screen.getByRole("button", { name: "Command palette" }).click();
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await expect.element(dialog).toBeVisible();
    await settled();
    await expectNoAxeViolations(document.body);

    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
    await expect.element(dialog).toBeVisible();
    const search = dialog.getByPlaceholder("Jump to a page…");
    await search.fill("Home");
    await dialog.getByRole("option", { name: "Home" }).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(nav.goto).toHaveBeenCalledWith("/w/acme");
  });
});

describe("BannerStack", () => {
  it("orders by the fixed list whatever the registration order, and unregisters", () => {
    const stack = new BannerStack();
    const limit = stack.register({
      id: "o",
      kind: "plan_limit",
      tone: "warning",
      title: "o",
      dismissible: false,
    });
    stack.register({
      id: "i",
      kind: "impersonation",
      tone: "warning",
      title: "i",
      dismissible: false,
    });
    expect(stack.visible.map((b) => b.kind)).toEqual(["impersonation", "plan_limit"]);
    limit();
    expect(stack.visible.map((b) => b.kind)).toEqual(["impersonation"]);
    stack.dismiss("i");
    expect(stack.visible).toHaveLength(1);
    expect(BANNER_ORDER[0]).toBe("impersonation");
  });
});

describe("PanelHost", () => {
  it("keeps the same panel, swaps a clean one, and asks before closing a dirty one", () => {
    const host = new PanelHost();
    const content = (() => {}) as never;
    let closed = 0;
    host.open({ id: "a", title: "A", content, onClose: () => (closed += 1) });
    host.open({ id: "a", title: "A", content });
    expect(closed).toBe(0);
    host.open({ id: "b", title: "B", content, dirty: () => true });
    expect(closed).toBe(1);
    host.close();
    expect(host.asking).toBe(true);
    host.keep();
    expect(host.current?.id).toBe("b");
    host.close();
    host.discard();
    expect(host.current).toBeNull();
  });

  it("disposes without asking, dropping a pending question and running the close", () => {
    const host = new PanelHost();
    const content = (() => {}) as never;
    let closed = 0;
    host.open({ id: "a", title: "A", content, dirty: () => true, onClose: () => (closed += 1) });
    host.close();
    expect(host.asking).toBe(true);
    host.dispose();
    expect(host.asking).toBe(false);
    expect(host.current).toBeNull();
    expect(closed).toBe(1);
    host.dispose();
    expect(closed).toBe(1);
  });
});
