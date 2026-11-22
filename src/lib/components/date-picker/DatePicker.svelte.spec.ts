import { CalendarDate } from "@internationalized/date";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./DatePicker.fixture.svelte";

async function setup(value?: CalendarDate, locale = "en-US") {
  const screen = await render(Fixture, { value, locale });
  return {
    screen,
    input: screen.getByRole("textbox", { name: "Apply on" }),
    output: screen.getByRole("status"),
    choose: screen.getByRole("button", { name: "Choose a date" }),
  };
}

describe("DatePicker", () => {
  it("shows the date in the viewer's locale", async () => {
    const { input } = await setup(new CalendarDate(2026, 3, 18), "de");
    await expect.element(input).toHaveValue("18.03.2026");
  });

  it("picks a date from the calendar and closes", async () => {
    const { screen, input, output, choose } = await setup(new CalendarDate(2026, 3, 18));
    await choose.click();
    await expectNoAxeViolations(document.body);
    await page.getByRole("button", { name: /March 20, 2026/ }).click();
    await expect.element(output).toHaveTextContent("2026-03-20");
    await expect.element(input).toHaveValue("03/20/2026");
    await expect
      .element(page.getByRole("button", { name: /March 20, 2026/ }))
      .not.toBeInTheDocument();
    await expectNoAxeViolations(screen.container);
  });

  it("reads a typed date on Enter, and flags text that is not a date", async () => {
    const { input, output } = await setup();
    await input.fill("04/01/2026");
    await userEvent.keyboard("{Enter}");
    await expect.element(output).toHaveTextContent("2026-04-01");

    await input.fill("02/30/2026");
    await userEvent.keyboard("{Enter}");
    await expect.element(input).toHaveAttribute("aria-invalid", "true");
    await expect.element(input).toHaveAccessibleDescription("Enter a date like 03/18/2026.");
    await expect.element(output).toHaveTextContent("2026-04-01");
  });

  it("clears to no date, then takes the same date again", async () => {
    const { screen, input, output, choose } = await setup(new CalendarDate(2026, 3, 18));
    await screen.getByRole("button", { name: "Clear the date" }).click();
    await expect.element(output).toHaveTextContent("none");
    await expect.element(input).toHaveValue("");

    await choose.click();
    await page.getByRole("button", { name: /March 18, 2026/ }).click();
    await expect.element(output).toHaveTextContent("2026-03-18");
    await expect.element(input).toHaveValue("03/18/2026");

    await input.fill("");
    await userEvent.keyboard("{Enter}");
    await expect.element(output).toHaveTextContent("none");
    await input.fill("03/18/2026");
    await userEvent.keyboard("{Enter}");
    await expect.element(output).toHaveTextContent("2026-03-18");
  });
});
