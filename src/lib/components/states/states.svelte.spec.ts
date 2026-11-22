import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import EmptyState from "./EmptyState.svelte";
import ErrorState from "./ErrorState.svelte";
import NotFound from "./NotFound.svelte";
import Unknown from "./Unknown.svelte";

describe("state components", () => {
  it("EmptyState shows its title and description", async () => {
    await render(EmptyState, { title: "No backups", description: "Take one to start" });
    await expect.element(page.getByText("No backups")).toBeVisible();
    await expect.element(page.getByText("Take one to start")).toBeVisible();
    await expectNoAxeViolations(document.body);
  });

  it("NotFound links back when given a place to go", async () => {
    await render(NotFound, { href: "/w/demo", linkLabel: "Back to connections" });
    await expect.element(page.getByText("Not found")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Back to connections" }))
      .toHaveAttribute("href", "/w/demo");
    await expectNoAxeViolations(document.body);
  });

  it("ErrorState lists every form-level problem of a field error", async () => {
    await render(ErrorState, {
      error: {
        kind: "fields",
        fields: {},
        form: ["Name is taken", "Type is unknown"],
        requestId: null,
      },
    });
    await expect.element(page.getByRole("alert")).toHaveTextContent("Name is taken");
    await expect.element(page.getByText("Type is unknown")).toBeVisible();
  });

  it("ErrorState hides Retry when no handler is given, even for a retryable read", async () => {
    await render(ErrorState, {
      error: {
        kind: "failed",
        message: "Something went wrong.",
        retry: true,
        keepDraft: false,
        requestId: null,
      },
    });
    expect(page.getByRole("button").elements()).toHaveLength(0);
  });

  it("Unknown says why on keyboard focus", async () => {
    await render(Unknown, { reason: "No grant on pg_policy" });
    const trigger = page.getByRole("button", { name: "Unknown" });
    (trigger.element() as HTMLElement).focus();
    await expect.element(page.getByText("No grant on pg_policy")).toBeVisible();
    await expect.element(trigger).toHaveAccessibleDescription("No grant on pg_policy");
    await expectNoAxeViolations(document.body);
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByText("No grant on pg_policy")).not.toBeInTheDocument();
  });
});
