import "../../../routes/layout.css";
import { createRawSnippet } from "svelte";
import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { Button } from "#lib/components/ui/button/index.ts";
import PlanLimitPrompt from "#lib/features/billing/limit/PlanLimitPrompt.svelte";
import type { PlanLimits } from "#lib/api/index.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import ErrorState from "./ErrorState.svelte";

// The other component specs run without the stylesheet, so axe cannot judge colour there. These
// load the real tokens and pin the three contrast fixes: error copy in the text colour with only
// the icon red, a solid danger button, and buttons inside alerts free of the link underline.

const textSnippet = (text: string) =>
  createRawSnippet(() => ({ render: () => `<span>${text}</span>` }));

const color = (element: Element) => getComputedStyle(element).color;

describe("state colours with the real tokens", () => {
  it("ErrorState writes its message in the text colour and keeps red for the icon", async () => {
    const screen = await render(ErrorState, {
      error: {
        kind: "failed",
        message: "Something went wrong.",
        retry: true,
        keepDraft: false,
        requestId: "req_1",
      },
      onRetry: () => {},
    });
    const title = screen.container.querySelector("[data-slot=alert-title]")!;
    const icon = screen.container.querySelector("[data-slot=error-state] > svg")!;
    expect(color(title)).toBe("rgb(26, 29, 35)");
    expect(color(icon)).toBe("rgb(220, 38, 38)");
    await expectNoAxeViolations(screen.container);
  });

  it("the destructive button is solid red under inverse text", async () => {
    const screen = await render(Button, {
      variant: "destructive",
      children: textSnippet("Delete"),
    });
    const button = page.getByRole("button", { name: "Delete" }).element();
    expect(getComputedStyle(button).backgroundColor).toBe("rgb(220, 38, 38)");
    expect(color(button)).toBe("rgb(255, 255, 255)");
    await expectNoAxeViolations(screen.container);
  });

  it("a button-styled link inside an alert carries no underline", async () => {
    const screen = await render(PlanLimitPrompt, {
      limit: "connections",
      limits: { connections: 3 } as PlanLimits,
      used: 3,
      workspaceId: "ws_1",
      canChangePlan: true,
    });
    const link = page.getByRole("link", { name: "Compare plans" }).element();
    expect(getComputedStyle(link).textDecorationLine).toBe("none");
    await expectNoAxeViolations(screen.container);
  });

  it("holds contrast in dark mode as well", async () => {
    document.documentElement.classList.add("dark");
    try {
      const screen = await render(ErrorState, {
        error: {
          kind: "failed",
          message: "Something went wrong.",
          retry: true,
          keepDraft: false,
          requestId: "req_1",
        },
        onRetry: () => {},
      });
      await render(Button, { variant: "destructive", children: textSnippet("Delete") });
      expect(getComputedStyle(page.getByRole("button", { name: "Delete" }).element()).color).toBe(
        "rgb(11, 15, 20)"
      );
      await expectNoAxeViolations(document.body);
      screen.unmount();
    } finally {
      document.documentElement.classList.remove("dark");
    }
  });
});
