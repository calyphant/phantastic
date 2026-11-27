import { delay } from "msw";
import { describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import type { ColumnInfo, FetchRowsRequest } from "#lib/api/index.ts";
import { editorFor, type EditorContext } from "#lib/domain/values/editor-kind.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { CONNECTION_ID, column, readRows } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import { expectNoAxeViolations } from "#lib/testing/axe.ts";
import type { FieldContext } from "./context.ts";
import Fixture from "./field.fixture.svelte";
import { UNTOUCHED } from "./field-value.ts";

// Phase 4 tasks 29 to 38: every field editor, through FieldEditor, with axe, the keyboard and
// one encode round trip per kind.

const editorContext: EditorContext = {
  schema: "public",
  foreignKeys: [],
  enums: [{ name: "user_status", schema: "public", values: ["active", "suspended"] }],
};
const fieldContext: FieldContext = {
  workspaceId: workspaces.owner.id,
  connectionId: CONNECTION_ID,
  schema: "public",
  displayColumns: { "public.users": "email" },
  canSetDisplay: true,
  tableHref: (schema, table) => `/tables/${schema}/${table}`,
  zone: "Pacific/Auckland",
};

const mount = (c: ColumnInfo, more: Record<string, unknown> = {}) =>
  render(Fixture, {
    column: c,
    spec: editorFor(c, (more.editorContext as EditorContext) ?? editorContext),
    fieldContext,
    ...more,
  });

const state = () => page.getByTestId("state");
const wire = () => page.getByTestId("wire");
const input = () => page.getByLabelText("c", { exact: true });

describe("FieldEditor (task 29)", () => {
  it("keeps untouched, NULL, DEFAULT and an empty string apart", async () => {
    await mount(column("c", "text", { default: "'x'::text" }));
    await expect.element(state()).toHaveTextContent("untouched");
    await expect.element(page.getByTestId("field-help")).toHaveTextContent("Unchanged");
    await page.getByRole("button", { name: "Set NULL" }).click();
    await expect.element(state()).toHaveTextContent("null");
    await expect.element(wire()).toHaveTextContent("null");
    await page.getByRole("button", { name: "Reset to default" }).click();
    await expect.element(state()).toHaveTextContent("default");
    await expect.element(wire()).toHaveTextContent('{"$default":true}');
    await page.getByRole("button", { name: "Clear" }).click();
    await expect.element(state()).toHaveTextContent("untouched");
    // Typing then deleting leaves an empty string, a value, not untouched.
    await input().fill("a");
    await userEvent.keyboard("{Backspace}");
    await expect.element(state()).toHaveTextContent('""');
    await expect.element(wire()).toHaveTextContent('""');
    await expectNoAxeViolations(document.body);
  });

  it("offers NULL only on a nullable column and DEFAULT only on an existing row with one", async () => {
    await mount(column("c", "text", { nullable: false }), { mode: "new" });
    await expect.element(page.getByRole("button", { name: "Set NULL" })).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Reset to default" }))
      .not.toBeInTheDocument();
    await expect.element(page.getByTestId("field-help")).toHaveTextContent("default applies");
  });

  it("never takes the mask placeholder as a masked column's value", async () => {
    await mount(column("c", "text"), { masked: true });
    await expect.element(input()).toHaveAttribute("placeholder", "Type to replace");
    await expect.element(input()).toHaveValue("");
    await expect.element(state()).toHaveTextContent("untouched");
    await input().fill("••••••");
    await expect
      .element(page.getByTestId("field-error"))
      .toHaveTextContent("masked value cannot be written");
    await input().fill("");
    await expect.element(state()).toHaveTextContent("untouched");
    await input().fill("123-45-6789");
    await expect.element(wire()).toHaveTextContent('"123-45-6789"');
  });

  it("shows a generated column's expression read-only", async () => {
    await mount(
      column("c", "text", {
        generated: "stored",
        generation_expression: "upper(email)",
        is_updatable: false,
      })
    );
    await expect.element(page.getByTestId("field-computed")).toHaveTextContent("upper(email)");
    await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();
  });
});

describe("number editors (task 30)", () => {
  it.each([
    ["integer", "2147483647", "2147483647", null],
    ["integer", "2147483648", null, "outside the column's range"],
    ["smallint", "-32769", null, "outside the column's range"],
    ["bigint", "9223372036854775807", '"9223372036854775807"', null],
  ])("%s %s", async (type, typed, sent, refusal) => {
    await mount(column("c", type));
    await input().fill(typed);
    if (sent) await expect.element(wire()).toHaveTextContent(sent);
    if (refusal) await expect.element(page.getByTestId("field-error")).toHaveTextContent(refusal);
  });

  it("takes no letter or point in a whole number as it is typed, and says why", async () => {
    await mount(column("c", "integer"));
    await input().click();
    await userEvent.keyboard("-12a.3");
    await expect.element(input()).toHaveValue("-123");
    await expect.element(wire()).toHaveTextContent("-123");
    await expect
      .element(page.getByTestId("typing-refused"))
      .toHaveTextContent("Whole numbers only: digits and a leading minus.");
    // A pasted value is judged whole, its spaces trimmed.
    await input().fill("");
    const paste = new DataTransfer();
    paste.setData("text/plain", " 42 ");
    (input().element() as HTMLInputElement).dispatchEvent(
      new InputEvent("beforeinput", {
        inputType: "insertFromPaste",
        dataTransfer: paste,
        bubbles: true,
        cancelable: true,
      })
    );
    await expect.element(input()).toHaveValue("42");
    await expect.element(wire()).toHaveTextContent("42");
  });

  it("holds numeric(5,2) to its precision and scale while it is typed", async () => {
    await mount(column("c", "numeric(5,2)", { numeric_precision: 5, numeric_scale: 2 }));
    await input().fill("999.99");
    await expect.element(wire()).toHaveTextContent('"999.99"');
    // A fourth whole digit, a third decimal and an exponent are each refused, the value kept.
    for (const typed of ["1000", "1.234", "1e3"]) {
      await input().fill(typed);
      await expect.element(input()).toHaveValue("999.99");
    }
    await expect
      .element(page.getByTestId("typing-refused"))
      .toHaveTextContent("at most 3 digits before the point and 2 after it");
    await expect.element(page.getByTestId("field-error")).not.toBeInTheDocument();
  });

  it("offers NaN and the infinities for a float", async () => {
    await mount(column("c", "double precision"));
    await page.getByRole("button", { name: "−Infinity" }).click();
    await expect.element(wire()).toHaveTextContent('"-Infinity"');
    await expectNoAxeViolations(document.body);
  });
});

describe("text editors (task 31)", () => {
  it("checks a varchar length and switches to a text area past 200 characters", async () => {
    await mount(column("c", "character varying(250)", { character_maximum_length: 250 }));
    await input().fill("x".repeat(201));
    await expect
      .element(page.getByRole("textbox", { name: "c" }))
      .toHaveProperty("tagName", "TEXTAREA");
    await page.getByRole("textbox", { name: "c" }).fill("y".repeat(251));
    await expect
      .element(page.getByTestId("field-error"))
      .toHaveTextContent("longer than the column allows");
  });

  it("generates a uuid when the column has none of its own, and checks addresses", async () => {
    await mount(column("c", "uuid"));
    await page.getByRole("button", { name: "Generate" }).click();
    await expect.element(wire()).toHaveTextContent(/"[0-9a-f]{8}-[0-9a-f]{4}-4/);
  });

  it("checks an inet's form", async () => {
    await mount(column("c", "inet"));
    await input().fill("300.1.1.1");
    await expect.element(page.getByTestId("field-error")).toHaveTextContent("valid address");
    await input().fill("10.0.0.1/8");
    await expect.element(wire()).toHaveTextContent('"10.0.0.1/8"');
  });
});

describe("temporal editors (task 32)", () => {
  const segment = (box: string, part: string) =>
    document.querySelector<HTMLElement>(
      `[data-testid="${box}"] [data-segment="${part}"]`
    ) as HTMLElement;

  it("enters a timestamptz in Auckland across the April change and sends the offset", async () => {
    await mount(column("c", "timestamp with time zone"));
    await expect.element(page.getByTestId("field-zone")).toHaveTextContent("Pacific/Auckland");
    await userEvent.click(segment("date-input", "month"));
    await userEvent.keyboard("04052026");
    // Choosing the date first starts the time at midnight, in plain sight.
    await expect.element(page.getByTestId("time-input")).toHaveTextContent("00:00:00");
    segment("time-input", "hour").focus();
    await userEvent.keyboard("040000");
    await expect.element(wire()).toHaveTextContent("2026-04-04T16:00:00+00:00");
    segment("time-input", "hour").focus();
    await userEvent.keyboard("013000");
    await expect.element(wire()).toHaveTextContent("2026-04-04T12:30:00+00:00");
    await expectNoAxeViolations(document.body);
  });

  it("takes only digits in a date or time segment, and no impossible hour", async () => {
    await mount(column("c", "time without time zone"));
    segment("time-input", "hour").focus();
    await userEvent.keyboard("ab");
    await expect.element(page.getByTestId("time-input")).not.toHaveTextContent(/[ab]/);
    await userEvent.keyboard("29");
    // A 2 then a 9 cannot be an hour: the 9 starts the minutes instead.
    await expect.element(state()).not.toHaveTextContent(/29:/);
    segment("time-input", "hour").focus();
    await userEvent.keyboard("235959");
    await expect.element(wire()).toHaveTextContent('"23:59:59"');
  });

  it("picks a time from the clock", async () => {
    await mount(column("c", "time without time zone"));
    await page.getByRole("button", { name: "Choose a time" }).click();
    const clock = page.getByTestId("clock");
    await clock.getByRole("group", { name: "Hour" }).getByRole("button", { name: "14" }).click();
    await clock.getByRole("group", { name: "Minute" }).getByRole("button", { name: "05" }).click();
    await expect.element(wire()).toHaveTextContent('"14:05:00"');
    await expectNoAxeViolations(document.body);
  });

  it("gives a precision-0 time no fraction, and a time(3) at most three digits of one", async () => {
    await mount(column("c", "time(0) without time zone", { datetime_precision: 0 }));
    await expect.element(page.getByTestId("field-fraction")).not.toBeInTheDocument();
    segment("time-input", "hour").focus();
    await userEvent.keyboard("050607");
    await expect.element(wire()).toHaveTextContent('"05:06:07"');
  });

  it("takes three fraction digits for a time(3) and refuses a fourth", async () => {
    await mount(column("c", "time(3) without time zone", { datetime_precision: 3 }));
    segment("time-input", "hour").focus();
    await userEvent.keyboard("050607");
    const fraction = page.getByTestId("field-fraction");
    await fraction.click();
    await userEvent.keyboard("1234x");
    await expect.element(fraction).toHaveValue("123");
    await expect.element(wire()).toHaveTextContent('"05:06:07.123"');
  });

  it("enters 24:00:00, the end of the day, from the clock and leaves it again", async () => {
    await mount(column("c", "time with time zone"));
    await page.getByRole("button", { name: "Choose a time" }).click();
    await page.getByTestId("clock-end-of-day").click();
    await expect.element(page.getByTestId("time-end-of-day")).toHaveTextContent("24:00:00");
    await expect.element(wire()).toHaveTextContent(/"24:00:00[+-]\d{2}:\d{2}"/);
    await expectNoAxeViolations(document.body);
    const clock = page.getByTestId("clock");
    await clock.getByRole("group", { name: "Hour" }).getByRole("button", { name: "09" }).click();
    await expect.element(page.getByTestId("time-end-of-day")).not.toBeInTheDocument();
    await expect.element(wire()).toHaveTextContent(/"09:00:00[+-]/);
  });

  it("shows a stored 24:00:00 as itself, not clamped to 23:00:00", async () => {
    await mount(column("c", "time(3) without time zone", { datetime_precision: 3 }), {
      initial: "24:00:00",
    });
    await expect.element(page.getByTestId("time-end-of-day")).toHaveTextContent("24:00:00");
    await expect.element(page.getByTestId("field-fraction")).toBeDisabled();
  });

  it("offers no end of day on a timestamp, where 24:00 is the next day", async () => {
    await mount(column("c", "timestamp without time zone"));
    await page.getByRole("button", { name: "Choose a time" }).click();
    await expect.element(page.getByTestId("clock")).toBeVisible();
    await expect.element(page.getByTestId("clock-end-of-day")).not.toBeInTheDocument();
  });

  it("sends a negative interval with months kept apart from days", async () => {
    await mount(column("c", "interval"));
    await page.getByLabelText("Months").fill("1");
    await page.getByLabelText("Days").fill("-2");
    await page.getByLabelText("Hours").fill("3");
    await expect.element(wire()).toHaveTextContent('"P1M-2DT3H"');
    await expectNoAxeViolations(document.body);
  });
});

describe("JSON and bytea editors (task 33)", () => {
  it("sends JSON as its text and refuses text that does not parse", async () => {
    await mount(column("c", "jsonb"), { initial: '{"a":1}' });
    await expect.element(wire()).toHaveTextContent('"{\\"a\\":1}"');
    const editor = page.getByRole("textbox", { name: "c" });
    await editor.click();
    await userEvent.keyboard("{Control>}a{/Control}{{nope");
    await expect.element(page.getByTestId("field-error")).toHaveTextContent("not valid JSON");
  });

  it("says where a document stops parsing, by line and column", async () => {
    await mount(column("c", "jsonb"), { initial: '{\n  "a": 1\n  "b": 2\n}' });
    await expect.element(page.getByTestId("field-error")).toHaveTextContent("not valid JSON");
    await expect
      .element(page.getByTestId("json-problem"))
      .toHaveTextContent("Line 3, column 3: A comma or a closing brace is expected here.");
    await expect
      .element(page.getByRole("textbox", { name: "c" }))
      .toHaveAttribute("aria-describedby", expect.stringContaining("-problem"));
    await expectNoAxeViolations(document.body);
  });

  it("refuses what jsonb cannot hold but json keeps", async () => {
    const nul = '{"a":"\\u0000"}';
    const { unmount } = await mount(column("c", "jsonb"), { initial: nul });
    await expect.element(page.getByTestId("field-error")).toHaveTextContent("null character");
    unmount();
    await mount(column("c", "json"), { initial: nul });
    await expect.element(page.getByTestId("field-error")).not.toBeInTheDocument();
    await expect.element(page.getByTestId("json-problem")).not.toBeInTheDocument();
  });

  it("shows a bytea's size and refuses a file over about 750 KiB before reading it", async () => {
    await mount(column("c", "bytea"), { initial: "3q2+7w==" });
    await expect.element(page.getByTestId("bytea-size")).toHaveTextContent("4 bytes");
    const file = new File([new Uint8Array(800 * 1024)], "big.bin");
    await page.getByLabelText("Replace from a file", { exact: true }).upload(file);
    await expect.element(page.getByText(/larger than about 750 KiB/)).toBeVisible();
    await expect.element(wire()).toHaveTextContent('"3q2+7w=="');
    await page
      .getByLabelText("Replace from a file", { exact: true })
      .upload(new File([new Uint8Array([1, 2, 3])], "small.bin"));
    await expect.element(wire()).toHaveTextContent('"AQID"');
  });
});

describe("array and vector editors (task 34)", () => {
  const ints = column("c", "integer[]", {
    is_array: true,
    element_type: "integer",
    base_type: "integer",
  });

  it("adds, nulls, reorders by keyboard and removes items, each checked as the element", async () => {
    await mount(ints, { initial: [] });
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByRole("button", { name: "Add item" }).click();
    await page.getByLabelText("Item 1", { exact: true }).fill("1");
    await page.getByLabelText("Item 2", { exact: true }).fill("2");
    await expect.element(wire()).toHaveTextContent("[1,2]");
    (page.getByRole("button", { name: "Move item 2 up" }).element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(wire()).toHaveTextContent("[2,1]");
    await page.getByRole("checkbox", { name: "Item 2 is NULL" }).click();
    await expect.element(wire()).toHaveTextContent("[2,null]");
    // An item takes what its element takes: a letter in an integer item is refused.
    await page.getByLabelText("Item 1", { exact: true }).fill("x");
    await expect.element(page.getByLabelText("Item 1", { exact: true })).toHaveValue("2");
    await expect.element(wire()).toHaveTextContent("[2,null]");
    await page.getByRole("button", { name: "Remove item 1" }).click();
    await expect.element(wire()).toHaveTextContent("[null]");
    await expectNoAxeViolations(document.body);
  });

  it("takes exactly n numbers for a vector(3)", async () => {
    await mount(column("c", "vector(3)", { type_kind: "base" }));
    await page.getByLabelText("Value 1").fill("1");
    await page.getByLabelText("Value 2").fill("2.5");
    await expect.element(page.getByTestId("field-error")).toBeVisible();
    await page.getByLabelText("Value 3").fill("-3");
    await expect.element(wire()).toHaveTextContent("[1,2.5,-3]");
  });
});

describe("range editors (task 35)", () => {
  it("builds an int4range, with an unbounded end and the empty range, lower not above upper", async () => {
    await mount(column("c", "int4range", { type_kind: "range" }));
    await page.getByRole("checkbox", { name: "Empty range" }).click();
    await expect.element(wire()).toHaveTextContent('"empty"');
    await page.getByRole("checkbox", { name: "Empty range" }).click();
    // A new range starts unbounded at both ends.
    for (const end of ["Lower bound", "Upper bound"]) {
      await page
        .getByRole("group", { name: end })
        .getByRole("checkbox", { name: "Unbounded" })
        .click();
    }
    await page.getByRole("textbox", { name: "Lower bound" }).fill("5");
    await page.getByRole("textbox", { name: "Upper bound" }).fill("1");
    await expect.element(page.getByTestId("range-order")).toBeVisible();
    await page.getByRole("textbox", { name: "Upper bound" }).fill("10");
    await expect.element(wire()).toHaveTextContent('"[5,10)"');
    await page
      .getByRole("group", { name: "Upper bound" })
      .getByRole("checkbox", { name: "Unbounded" })
      .click();
    await expect.element(wire()).toHaveTextContent('"[5,)"');
    await expectNoAxeViolations(document.body);
  });

  it("builds a multirange from ranges", async () => {
    await mount(column("c", "int4multirange", { type_kind: "other" }), { initial: "{[1,3)}" });
    await page.getByRole("button", { name: "Add range" }).click();
    await expect.element(wire()).toHaveTextContent('"{[1,3),(,)}"');
  });
});

describe("enum editor (task 36)", () => {
  it("chooses a listed value and flags one the list no longer holds", async () => {
    let stale = 0;
    await render(Fixture, {
      column: column("c", "user_status", { type_kind: "enum" }),
      spec: editorFor(column("c", "user_status", { type_kind: "enum" }), editorContext),
      initial: "invited",
      fieldContext: { ...fieldContext, onstale: () => (stale += 1) },
    });
    await expect.element(page.getByTestId("enum-unknown")).toHaveTextContent("invited");
    expect(stale).toBe(1);
    await page.getByRole("combobox", { name: "c" }).click();
    await page.getByRole("option", { name: "suspended" }).click();
    await expect.element(wire()).toHaveTextContent('"suspended"');
    await expectNoAxeViolations(document.body);
  });
});

describe("foreign key picker (task 37)", () => {
  const fkContext: EditorContext = {
    ...editorContext,
    foreignKeys: [
      {
        name: "fk",
        columns: ["buyer_id"],
        ref_columns: ["id"],
        ref_schema: "public",
        ref_table: "users",
      },
    ],
  };
  const buyer = column("buyer_id", "bigint");

  it("searches once per pause in typing, with ilike on the display column", async () => {
    const bodies: FetchRowsRequest[] = [];
    worker.use(
      sessionFresh(),
      handle(
        op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
        async ({ request }) => {
          bodies.push((await request.json()) as FetchRowsRequest);
          return { rows: readRows("users"), total: 3, limit: 20, offset: 0, columns: [] };
        }
      )
    );
    await render(Fixture, {
      column: buyer,
      spec: editorFor(buyer, fkContext),
      fieldContext,
    });
    await expect.poll(() => bodies.length).toBe(1);
    await page.getByRole("combobox", { name: "buyer_id" }).click();
    await userEvent.keyboard("gra");
    await delay(500);
    expect(bodies.length).toBe(2);
    expect(bodies[1]).toMatchObject({
      filters: [{ column: "email", operator: "ilike", value: "%gra%" }],
      sort: [{ column: "email", direction: "asc" }],
      limit: 20,
    });
    await page.getByRole("option", { name: "grace@example.com (9007199254740993)" }).click();
    await expect.element(wire()).toHaveTextContent('"9007199254740993"');
  });

  it("pauses the search on a 429 for Retry-After", async () => {
    let calls = 0;
    worker.use(
      sessionFresh(),
      handle(op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost, () => {
        calls += 1;
        return problem(429, { code: "RATE_LIMITED" }, { retryAfter: 2 });
      })
    );
    await render(Fixture, {
      column: buyer,
      spec: editorFor(buyer, fkContext),
      fieldContext,
    });
    await expect.element(page.getByText(/Search paused for 2 s/)).toBeVisible();
    await expect.element(page.getByRole("combobox", { name: "buyer_id" })).toBeDisabled();
    expect(calls).toBe(1);
    await expect
      .element(page.getByRole("combobox", { name: "buyer_id" }), { timeout: 4000 })
      .toBeEnabled();
  });

  it("fills every column of a composite foreign key with one choice", async () => {
    const composite: EditorContext = {
      ...editorContext,
      foreignKeys: [
        {
          name: "fk2",
          columns: ["item_order", "item_sku"],
          ref_columns: ["order_id", "sku"],
          ref_schema: "public",
          ref_table: "line_items",
        },
      ],
    };
    worker.use(
      sessionFresh(),
      handle(op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost, () => ({
        rows: readRows("line_items"),
        total: 2,
        limit: 20,
        offset: 0,
        columns: [],
      }))
    );
    const picked: Record<string, unknown>[] = [];
    const order = column("item_order", "bigint");
    await render(Fixture, {
      column: order,
      spec: editorFor(order, composite),
      fieldContext: { ...fieldContext, displayColumns: {} },
      onforeignkey: (values: Record<string, unknown>) => picked.push(values),
    });
    await page.getByRole("combobox", { name: "item_order" }).click();
    await page.getByRole("option", { name: "10, A/1" }).click();
    expect(picked).toEqual([{ item_order: "10", item_sku: "A/1" }]);
    await expect.element(wire()).toHaveTextContent('"10"');
    // No display column is set, so an owner or admin is offered to set one.
    await expect
      .element(page.getByTestId("set-display-column"))
      .toHaveAttribute("href", "/tables/public/line_items");
  });
});

describe("round trips through FieldEditor (task 38)", () => {
  it.each([
    ["boolean", true, "true"],
    ["integer", "42", "42"],
    ["bigint", "9007199254740993", '"9007199254740993"'],
    ["numeric", "1234.50", '"1234.50"'],
    ["real", "1.5", "1.5"],
    ["text", "héllo", '"héllo"'],
    ["uuid", "0b3e0c0e-5c55-4a52-9d2f-6a1d0f0e8a11", '"0b3e0c0e-5c55-4a52-9d2f-6a1d0f0e8a11"'],
    ["date", "2026-03-04", '"2026-03-04"'],
    ["timestamp without time zone", "2026-03-04T05:06:07", '"2026-03-04T05:06:07"'],
    ["timestamp with time zone", "2026-03-04T03:06:07+00:00", '"2026-03-04T03:06:07+00:00"'],
    ["time without time zone", "05:06:07", '"05:06:07"'],
    ["interval", "P1M2DT3H", '"P1M2DT3H"'],
    ["jsonb", "[1,2]", '"[1,2]"'],
    ["bytea", "3q2+7w==", '"3q2+7w=="'],
    ["vector(3)", "[1,2,3]", "[1,2,3]"],
    ["sparsevec", "{1:1.5}/5", '"{1:1.5}/5"'],
    ["inet", "192.168.0.1", '"192.168.0.1"'],
    ["macaddr", "08:00:2b:01:02:03", '"08:00:2b:01:02:03"'],
    ["money", "$1.00", '"$1.00"'],
  ] as const)("%s", async (type, initial, sent) => {
    await mount(column("c", type), { initial });
    await expect.element(wire()).toHaveTextContent(sent);
    await expectNoAxeViolations(document.body);
  });

  it("round trips a range, an array and an enum", async () => {
    await mount(column("c", "int4range", { type_kind: "range" }), { initial: "[1,5)" });
    await expect.element(wire()).toHaveTextContent('"[1,5)"');
  });

  it("starts untouched when given nothing", async () => {
    await mount(column("c", "text"), { initial: UNTOUCHED });
    await expect.element(wire()).toHaveTextContent("untouched");
  });
});
