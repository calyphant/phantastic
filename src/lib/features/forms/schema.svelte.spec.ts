import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import Fixture from "./form.fixture.svelte";

describe("formSchema", () => {
  it("carries the body's maxLength and pattern into the inputs", async () => {
    await render(Fixture);
    const ticket = page.getByRole("textbox", { name: "Ticket" });
    await expect.element(ticket).toHaveAttribute("maxlength", "64");
    await expect.element(ticket).toHaveAttribute("pattern", "^[A-Za-z0-9._#-]+$");
    await expect
      .element(page.getByRole("textbox", { name: "Reason" }))
      .toHaveAttribute("maxlength", "1000");
  });

  it("rejects input that breaks the pattern or the length, and clears once it is fixed", async () => {
    await render(Fixture);
    const ticket = page.getByRole("textbox", { name: "Ticket" });
    await userEvent.fill(ticket, "INC 42!");
    await userEvent.fill(page.getByRole("textbox", { name: "Reason" }), "short");
    await userEvent.click(page.getByRole("button", { name: "Request access" }));
    await expect.element(page.getByTestId("ticket-error")).toBeVisible();
    await expect.element(page.getByTestId("reason-error")).toBeVisible();

    // After a submit, each field revalidates as it changes, against the same schema.
    await userEvent.fill(ticket, "INC-42");
    await userEvent.tab();
    await expect.element(page.getByTestId("ticket-error")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("reason-error")).toBeVisible();
  });
});
