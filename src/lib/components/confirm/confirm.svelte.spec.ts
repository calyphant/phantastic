import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./confirm.fixture.svelte";

const openDialog = async () => {
  await userEvent.click(page.getByRole("button", { name: "Delete table" }));
  const dialog = page.getByRole("alertdialog");
  await expect.element(dialog).toBeVisible();
  return dialog;
};

/** A promise the test settles by hand, to hold a confirmation in flight. */
function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

describe("ConfirmDialog", () => {
  it("names the target and the consequence, opens on Cancel, and puts the action last", async () => {
    await render(Fixture, { onConfirm: vi.fn() });
    const dialog = await openDialog();
    await expect.element(dialog).toHaveAccessibleName("Delete this backup?");
    await expect.element(dialog.getByText("nightly-2026-11-20")).toBeVisible();
    await expect
      .element(dialog.getByText("The file is removed from storage. This cannot be undone."))
      .toBeVisible();
    await expect.element(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
    const buttons = dialog
      .getByRole("button")
      .elements()
      .map((b) => b.textContent?.trim());
    expect(buttons).toEqual(["Cancel", "Delete backup"]);
    await expectNoAxeViolations(document.body);
  });

  it("runs the action once however often it is pressed, and closes when it is done", async () => {
    const flight = deferred();
    const onConfirm = vi.fn(() => flight.promise);
    await render(Fixture, { onConfirm });
    const dialog = await openDialog();
    const action = dialog.getByRole("button", { name: "Delete backup" });
    await userEvent.click(action);
    await expect.element(action).toBeDisabled();
    (action.element() as HTMLButtonElement).click();
    expect(onConfirm).toHaveBeenCalledOnce();
    flight.resolve();
    await expect.element(page.getByTestId("open")).toHaveTextContent("false");
  });

  it("stays open when the action fails, so the caller can say why", async () => {
    await render(Fixture, { onConfirm: () => Promise.reject(new Error("refused")) });
    const dialog = await openDialog();
    const action = dialog.getByRole("button", { name: "Delete backup" });
    await userEvent.click(action);
    await expect.element(action).toBeEnabled();
    await expect.element(page.getByTestId("open")).toHaveTextContent("true");
  });

  it("aborts the action in flight when the dialog is closed", async () => {
    let signal: AbortSignal | undefined;
    await render(Fixture, {
      onConfirm: (s: AbortSignal) => {
        signal = s;
        return new Promise<void>(() => {});
      },
    });
    const dialog = await openDialog();
    await userEvent.click(dialog.getByRole("button", { name: "Delete backup" }));
    expect(signal?.aborted).toBe(false);
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByTestId("open")).toHaveTextContent("false");
    expect(signal?.aborted).toBe(true);
  });

  it("holds open while work that cannot be stopped runs, and says why (C15)", async () => {
    const flight = deferred();
    let signal: AbortSignal | undefined;
    await render(Fixture, {
      cancellable: false,
      onConfirm: (s: AbortSignal) => {
        signal = s;
        return flight.promise;
      },
    });
    const dialog = await openDialog();
    await userEvent.click(dialog.getByRole("button", { name: "Delete backup" }));
    await expect.element(dialog.getByTestId("confirm-locked")).toBeVisible();
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    await expect.element(cancel).toBeDisabled();
    (cancel.element() as HTMLButtonElement).click();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByTestId("open")).toHaveTextContent("true");
    expect(signal?.aborted).toBe(false);
    flight.resolve();
    await expect.element(page.getByTestId("open")).toHaveTextContent("false");
  });

  it("can be closed again once work that cannot be stopped has failed", async () => {
    const flight = deferred();
    await render(Fixture, { cancellable: false, onConfirm: () => flight.promise });
    const dialog = await openDialog();
    await userEvent.click(dialog.getByRole("button", { name: "Delete backup" }));
    flight.reject(new Error("refused"));
    const cancel = dialog.getByRole("button", { name: "Cancel" });
    await expect.element(cancel).toBeEnabled();
    await expect.element(dialog.getByTestId("confirm-locked")).not.toBeInTheDocument();
    await userEvent.click(cancel);
    await expect.element(page.getByTestId("open")).toHaveTextContent("false");
  });
});

describe("TypedConfirmDialog", () => {
  it("enables the action only for an exact match, with no trimming or case folding", async () => {
    const onConfirm = vi.fn();
    await render(Fixture, { typed: true, onConfirm });
    const dialog = await openDialog();
    const field = dialog.getByRole("textbox", { name: "Type Users to confirm" });
    await expect.element(field).toHaveFocus();
    const action = dialog.getByRole("button", { name: "Drop table" });
    await expect.element(action).toBeDisabled();

    for (const near of ["users", "USERS", " Users", "Users ", "Users​"]) {
      await userEvent.clear(field);
      await userEvent.fill(field, near);
      await expect.element(action).toBeDisabled();
    }
    await userEvent.clear(field);
    await userEvent.fill(field, "Users");
    await expect.element(dialog.getByText("That matches.")).toBeVisible();
    await expect.element(action).toBeEnabled();
    await expectNoAxeViolations(document.body);
    await userEvent.click(action);
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("starts empty every time it opens", async () => {
    await render(Fixture, { typed: true, onConfirm: vi.fn() });
    let dialog = await openDialog();
    await userEvent.fill(dialog.getByRole("textbox"), "Users");
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await expect.element(page.getByTestId("open")).toHaveTextContent("false");
    dialog = await openDialog();
    await expect.element(dialog.getByRole("textbox")).toHaveValue("");
    await expect.element(dialog.getByRole("button", { name: "Drop table" })).toBeDisabled();
  });
});
