import { describe, expect, it } from "vitest";
import { DEFAULT } from "#lib/domain/values/encode.ts";
import { editorFor, type EditorSpec } from "#lib/domain/values/editor-kind.ts";
import { UNTOUCHED } from "#lib/features/values/field-value.ts";
import { readRows, tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { blankFields, isDirty, rowVersionOf, startValue, toInsert, toUpdate } from "./row-draft.ts";

const columns = tableDetails.users.columns ?? [];
const specs: Record<string, EditorSpec> = Object.fromEntries(
  columns.map((c) => [c.name, editorFor(c, { schema: "public", foreignKeys: [], enums: [] })])
);
const read = readRows("users")[0];
const sensitive = ["ssn"];

describe("toUpdate (D14)", () => {
  it("sends only the changed columns, and the row as read without masked columns", () => {
    const fields = { ...blankFields(columns), age: "37", email: "ada@example.com" };
    const built = toUpdate(fields, read, sensitive, specs);
    expect(built).toEqual({
      ok: true,
      body: {
        // `email` was set back to what was read, so it is not a change.
        data: { age: 37 },
        row_version: Object.fromEntries(Object.entries(read).filter(([k]) => k !== "ssn")),
      },
    });
    expect(built.ok && "ssn" in built.body.row_version).toBe(false);
  });

  it("does not send a column whose value starts as read but travels in another form", () => {
    // Every field of an opened row starts from its value as read: a json document read as an
    // object starts as its text, and a timestamp or numeric in its own text form.
    const fields = Object.fromEntries(
      columns.map((c) => [c.name, startValue(c, read, sensitive.includes(c.name))])
    );
    const built = toUpdate({ ...fields, age: "37" }, read, sensitive, specs);
    expect(built.ok && built.body.data).toEqual({ age: 37 });
    expect(isDirty({ identity: "x", mode: "existing", read, fields }, specs, sensitive)).toBe(
      false
    );
  });

  it("leaves an untouched masked column out, and sends a typed one", () => {
    const untouched = toUpdate({ ...blankFields(columns), age: "1" }, read, sensitive, specs);
    expect(untouched.ok && untouched.body.data).toEqual({ age: 1 });
    const typed = toUpdate({ ...blankFields(columns), ssn: "999-99-9999" }, read, sensitive, specs);
    expect(typed.ok && typed.body.data).toEqual({ ssn: "999-99-9999" });
  });

  it("sends DEFAULT as {$default: true}", () => {
    const built = toUpdate({ ...blankFields(columns), status: DEFAULT }, read, sensitive, specs);
    expect(built.ok && built.body.data).toEqual({ status: { $default: true } });
  });

  it("refuses the mask placeholder in a masked column", () => {
    const built = toUpdate({ ...blankFields(columns), ssn: "••••••" }, read, sensitive, specs);
    expect(built).toEqual({ ok: false, errors: { ssn: "masked" } });
  });

  it("names every field that cannot be encoded", () => {
    const built = toUpdate(
      { ...blankFields(columns), age: "x", score: "1e3" },
      read,
      sensitive,
      specs
    );
    expect(built).toEqual({ ok: false, errors: { age: "not_an_integer", score: "not_a_number" } });
  });
});

describe("toInsert (D14)", () => {
  it("sends only the touched columns, NULL and DEFAULT included", () => {
    const built = toInsert(
      { ...blankFields(columns), email: "new@example.com", age: null, status: DEFAULT },
      specs
    );
    expect(built).toEqual({
      ok: true,
      body: { email: "new@example.com", age: null, status: { $default: true } },
    });
  });
});

describe("drafts", () => {
  it("is dirty only once a field differs from the row as read", () => {
    const draft = {
      identity: "lock:1",
      mode: "existing" as const,
      read,
      fields: blankFields(columns),
    };
    expect(isDirty(draft, specs, sensitive)).toBe(false);
    expect(isDirty({ ...draft, fields: { ...draft.fields, age: "36" } }, specs, sensitive)).toBe(
      false
    );
    expect(isDirty({ ...draft, fields: { ...draft.fields, age: "37" } }, specs, sensitive)).toBe(
      true
    );
  });

  it("starts an edited field from the value as read, and a masked one empty", () => {
    const age = columns.find((c) => c.name === "age")!;
    const ssn = columns.find((c) => c.name === "ssn")!;
    expect(startValue(age, read, false)).toBe("36");
    expect(startValue(ssn, read, true)).toBe(UNTOUCHED);
  });

  it("keeps row_version to the wire values as read", () => {
    expect(
      rowVersionOf({ id: "9007199254740993", ssn: "••••••", profile: { a: 1 } }, sensitive)
    ).toEqual({
      id: "9007199254740993",
      profile: { a: 1 },
    });
  });
});
