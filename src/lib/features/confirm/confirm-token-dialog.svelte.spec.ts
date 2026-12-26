import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./confirm-token.fixture.svelte";
import type { Challenge } from "./confirm-token.svelte.ts";

type Send = (token: string, signal: AbortSignal) => Promise<void>;

const challenge = (extra: Partial<Challenge> = {}): Challenge => ({
  token: "tok_secret_123",
  expiresInSeconds: 300,
  receivedAt: Date.now(),
  message: "This statement changes many rows.",
  riskLevel: "destructive",
  riskReasons: ["DeleteStmt classified destructive"],
  ...extra,
});

const ask = async () => {
  await userEvent.click(page.getByRole("button", { name: "Run", exact: true }));
  const dialog = page.getByRole("alertdialog");
  await expect.element(dialog).toBeVisible();
  return dialog;
};

describe("ConfirmTokenDialog", () => {
  afterEach(() => vi.useRealTimers());

  it("shows the server's message, risk and SQL and sends the token once", async () => {
    const onConfirm = vi.fn<Send>(() => Promise.resolve());
    await render(Fixture, { challenge: challenge(), onConfirm });
    const dialog = await ask();
    await expect.element(dialog.getByText("This statement changes many rows.")).toBeVisible();
    await expect.element(dialog.getByText("DeleteStmt classified destructive")).toBeVisible();
    await expect.element(dialog.getByText("Destructive", { exact: true })).toBeVisible();
    await expect.element(dialog.getByText("DELETE FROM orders")).toBeVisible();
    // The token is carried, never shown.
    expect(document.body.textContent).not.toContain("tok_secret_123");
    await expectNoAxeViolations(document.body);

    await userEvent.click(dialog.getByRole("button", { name: "Run anyway" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onConfirm.mock.calls[0][0]).toBe("tok_secret_123");
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it("drops the token when the input changes", async () => {
    const onConfirm = vi.fn<Send>(() => Promise.resolve());
    await render(Fixture, { challenge: challenge(), onConfirm });
    await ask();
    // The edit button sits behind the modal; the change arrives as it would from the editor.
    (page.getByRole("button", { name: "Edit" }).element() as HTMLButtonElement).click();
    await expect.element(page.getByRole("alertdialog")).not.toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("says when the token has expired and sends nothing", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    const onConfirm = vi.fn<Send>(() => Promise.resolve());
    const onExpire = vi.fn();
    await render(Fixture, {
      challenge: challenge({ expiresInSeconds: 3 }),
      onConfirm,
      onExpire,
    });
    const dialog = await ask();
    await vi.advanceTimersByTimeAsync(4000);
    await expect.element(dialog.getByText("This confirmation has expired")).toBeVisible();
    expect(onExpire).toHaveBeenCalledOnce();
    await expect.element(dialog.getByRole("button", { name: "Run anyway" })).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("says the token was spent when the resend fails, instead of offering it again", async () => {
    const onConfirm = vi.fn<Send>(() => Promise.reject(new Error("network")));
    await render(Fixture, { challenge: challenge(), onConfirm });
    const dialog = await ask();
    const action = dialog.getByRole("button", { name: "Run anyway" });
    await userEvent.click(action);
    await expect.element(dialog.getByText("This confirmation was used")).toBeVisible();
    await expect.element(action).toBeDisabled();
  });

  it("asks for the typed name when given one", async () => {
    const onConfirm = vi.fn<Send>(() => Promise.resolve());
    await render(Fixture, { challenge: challenge(), expected: "orders", onConfirm });
    const dialog = await ask();
    const action = dialog.getByRole("button", { name: "Run anyway" });
    await expect.element(action).toBeDisabled();
    await userEvent.fill(dialog.getByRole("textbox", { name: "Type orders to confirm" }), "orders");
    await userEvent.click(action);
    expect(onConfirm).toHaveBeenCalledWith("tok_secret_123", expect.any(AbortSignal));
  });

  it("renders governedBy, statementClass, 1-based statementIndexes, and reopened notice (Phase 7 D8)", async () => {
    const onConfirm = vi.fn<Send>(() => Promise.resolve());
    await render(Fixture, {
      challenge: challenge({
        governedBy: "migration",
        statementClass: "ddl",
        statementIndexes: [1, 3],
      }),
      reopened: true,
      onConfirm,
    });
    const dialog = await ask();
    await expect.element(dialog.getByText(/Earlier confirmation expired/)).toBeVisible();
    await expect
      .element(dialog.getByText(/Migration registry confirmation \(expires in 10 minutes\)/))
      .toBeVisible();
    await expect.element(dialog.getByText(/Statement class: ddl/)).toBeVisible();
    await expect.element(dialog.getByText(/Triggered by statements: 2, 4/)).toBeVisible();
  });
});
