import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import Fixture from "./picker.fixture.svelte";

// Phase 5 task 39 (D15): the type picker builds the type text a column form sends.

async function choose(name: string) {
  await page.getByRole("combobox", { name: "Type" }).click();
  await userEvent.keyboard(name);
  await page
    .getByRole("option", { name: new RegExp(`^${name}`) })
    .first()
    .click();
}

describe("ColumnTypePicker", () => {
  it("builds varchar(255)", async () => {
    await render(Fixture);
    await choose("varchar");
    await page.getByLabelText("Length").fill("255");
    await expect.element(page.getByTestId("sql")).toHaveTextContent("varchar(255)");
  });

  it("builds numeric(10,2)", async () => {
    await render(Fixture);
    await choose("numeric");
    await page.getByLabelText("Precision").fill("10");
    await page.getByLabelText("Scale").fill("2");
    await expect.element(page.getByTestId("sql")).toHaveTextContent("numeric(10,2)");
  });

  it("builds vector(1536) from a preset, with the extension it needs", async () => {
    await render(Fixture, { installed: new Set<string>() });
    await choose("vector");
    await expect.element(page.getByTestId("type-needs")).toHaveTextContent("vector");
    await page.getByLabelText("Embedding model").click();
    await page.getByRole("option", { name: "openai_small (1536)" }).click();
    await expect.element(page.getByTestId("sql")).toHaveTextContent("vector(1536)");
    await expect
      .element(page.getByTestId("column"))
      .toHaveTextContent('{"data_type":"vector","vector_dimensions":1536}');
  });

  it("builds text[] and passes axe", async () => {
    await render(Fixture);
    await choose("text");
    await page.getByLabelText("List of values (array)").click();
    await expect.element(page.getByTestId("sql")).toHaveTextContent("text[]");
    await expectNoAxeViolations(document.body);
  });
});
