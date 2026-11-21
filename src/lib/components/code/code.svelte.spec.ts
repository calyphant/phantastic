import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import CodeView from "./CodeView.svelte";
import Fixture from "./sql-editor.fixture.svelte";

const content = () => page.getByRole("textbox", { name: "Query" });

describe("CodeView", () => {
  it("shows the SQL read-only, follows new SQL and is destroyed with the component", async () => {
    const screen = await render(CodeView, { code: "SELECT 1;", label: "Migration SQL" });
    const view = page.getByRole("textbox", { name: "Migration SQL" });
    await expect.element(view).toHaveTextContent("SELECT 1;");
    await expect.element(view).toHaveAttribute("aria-readonly", "true");
    await expect.element(view).toHaveAttribute("contenteditable", "false");
    await expectNoAxeViolations(screen.container);

    await screen.rerender({ code: "DROP TABLE t;", label: "Migration SQL" });
    await expect.element(view).toHaveTextContent("DROP TABLE t;");

    screen.unmount();
    expect(document.querySelector(".cm-editor")).toBeNull();
  });
});

describe("SqlEditor", () => {
  it("writes typing to the bound value, once per change", async () => {
    const onChange = vi.fn();
    await render(Fixture, { onChange });
    await userEvent.click(content());
    await userEvent.keyboard("select");
    await expect.element(page.getByRole("status")).toHaveTextContent("select");
    // One call for the initial value, then one per keystroke: no echo from the view.
    expect(onChange).toHaveBeenCalledTimes(1 + "select".length);
    await expectNoAxeViolations(document.body);
  });

  it("replaces the document when the value is set from outside, without writing it back", async () => {
    const onChange = vi.fn();
    await render(Fixture, { initial: "SELECT 1", onChange });
    await userEvent.click(page.getByRole("button", { name: "Replace" }));
    await expect.element(content()).toHaveTextContent("SELECT 2");
    expect(onChange.mock.calls.map(([v]) => v)).toEqual(["SELECT 1", "SELECT 2"]);
  });

  it("completes table names from the schema", async () => {
    await render(Fixture, { schema: { accounts: ["id", "email"] } });
    await userEvent.click(content());
    await userEvent.keyboard("SELECT * FROM acc");
    await expect.element(page.getByRole("option", { name: /accounts/ })).toBeVisible();
  });

  it("runs Mod-Enter with the current SQL", async () => {
    const onSubmit = vi.fn();
    await render(Fixture, { initial: "SELECT 3", onSubmit });
    await userEvent.click(content());
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledWith("SELECT 3");
  });

  it("does not take typing while disabled", async () => {
    await render(Fixture, { initial: "SELECT 4", disabled: true });
    await expect.element(content()).toHaveAttribute("aria-disabled", "true");
    await expect.element(content()).toHaveAttribute("contenteditable", "false");
  });
});
