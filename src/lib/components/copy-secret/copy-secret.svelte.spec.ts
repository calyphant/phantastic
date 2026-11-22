import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import CopySecret from "./CopySecret.svelte";

const SECRET = "postgres://app:s3cr3t@db.internal/app";

/** Every attribute value in the subtree, where a secret must never appear. */
const attributes = (root: Element) =>
  [root, ...root.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.value));

describe("CopySecret", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is masked until revealed, and keeps the value out of every attribute", async () => {
    const screen = await render(CopySecret, { value: SECRET, label: "Connection string" });
    expect(screen.container.textContent).not.toContain(SECRET);
    await expectNoAxeViolations(screen.container);

    const reveal = page.getByRole("button", { name: "Show Connection string" });
    await userEvent.click(reveal);
    await expect.element(page.getByText(SECRET)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Hide Connection string" }))
      .toHaveAttribute("aria-pressed", "true");
    expect(attributes(screen.container).join(" ")).not.toContain("s3cr3t");
  });

  it("starts masked again for a new value", async () => {
    const screen = await render(CopySecret, { value: SECRET, label: "Key" });
    await userEvent.click(page.getByRole("button", { name: "Show Key" }));
    await screen.rerender({ value: "rotated-key", label: "Key" });
    expect(screen.container.textContent).not.toContain("rotated-key");
  });

  it("copies the value and says so without repeating it", async () => {
    const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const log = vi.spyOn(console, "log");
    const screen = await render(CopySecret, { value: SECRET, label: "Key" });
    await userEvent.click(page.getByRole("button", { name: "Copy Key" }));
    expect(write).toHaveBeenCalledWith(SECRET);
    await expect.element(page.getByText("Key copied")).toBeInTheDocument();
    expect(screen.container.textContent).not.toContain(SECRET);
    expect(log).not.toHaveBeenCalled();
  });

  it("does not leak the value when the clipboard refuses", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error(SECRET));
    const error = vi.spyOn(console, "error");
    await render(CopySecret, { value: SECRET, label: "Key" });
    await userEvent.click(page.getByRole("button", { name: "Copy Key" }));
    expect(error.mock.calls.flat().join(" ")).not.toContain("s3cr3t");
    expect(page.getByText("Key copied").elements()).toHaveLength(0);
  });
});
