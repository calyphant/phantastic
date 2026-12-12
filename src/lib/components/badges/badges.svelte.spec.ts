import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import RiskBadge from "./RiskBadge.svelte";
import StatusBadge from "./StatusBadge.svelte";

describe("StatusBadge", () => {
  it("names the state in words, with an icon", async () => {
    await render(StatusBadge, { kind: "connection", value: "unreachable" });
    const badge = page.getByText("Unreachable");
    await expect.element(badge).toBeVisible();
    expect(badge.element().querySelector("svg")).not.toBeNull();
    await expectNoAxeViolations(document.body);
  });

  it("keeps kinds apart where a value repeats", async () => {
    await render(StatusBadge, { kind: "job", value: "COMPLETED" });
    await expect.element(page.getByText("Completed")).toBeVisible();
  });

  it("renders a state from a newer server as unknown, with the value in the reason", async () => {
    await render(StatusBadge, { kind: "migration", value: "quarantined" });
    const trigger = page.getByRole("button", { name: "Unknown" });
    (trigger.element() as HTMLElement).focus();
    await expect.element(trigger).toHaveAccessibleDescription(/"quarantined"/);
  });

  it("renders a missing state as unknown", async () => {
    await render(StatusBadge, { kind: "backup", value: null });
    await expect.element(page.getByRole("button", { name: "Unknown" })).toBeVisible();
  });

  it("does not take a key from the prototype as a state", async () => {
    await render(StatusBadge, { kind: "restore", value: "toString" });
    await expect.element(page.getByRole("button", { name: "Unknown" })).toBeVisible();
  });

  it("names a series state in words, with an icon", async () => {
    await render(StatusBadge, { kind: "series", value: "archived" });
    const badge = page.getByText("Archived");
    await expect.element(badge).toBeVisible();
    expect(badge.element().querySelector("svg")).not.toBeNull();
    await expectNoAxeViolations(document.body);
  });
});

describe("RiskBadge", () => {
  it("shows the server's level and its reasons on focus", async () => {
    await render(RiskBadge, { level: "destructive", reasons: ["Drops column email"] });
    const trigger = page.getByRole("button", { name: /Destructive/ });
    (trigger.element() as HTMLElement).focus();
    await expect.element(page.getByText("Drops column email")).toBeVisible();
    await expectNoAxeViolations(document.body);
  });

  it("is a plain badge when there is nothing more to say", async () => {
    await render(RiskBadge, { level: "safe" });
    await expect.element(page.getByText("Safe")).toBeVisible();
    expect(page.getByRole("button").elements()).toHaveLength(0);
  });

  it.each([undefined, null, "catastrophic"])("shows %s as risky and says why", async (level) => {
    await render(RiskBadge, { level });
    const trigger = page.getByRole("button", { name: /Risky/ });
    (trigger.element() as HTMLElement).focus();
    await expect.element(page.getByText(/did not classify/)).toBeVisible();
  });
});
