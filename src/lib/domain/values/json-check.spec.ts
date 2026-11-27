import { describe, expect, it } from "vitest";
import { checkJson } from "./json-check.ts";

// JSON as PostgreSQL reads it: the documents `json` and `jsonb` accept, and the first problem,
// with its place, in those they refuse.

const problem = (text: string, binary = true) => checkJson(text, binary)?.problem ?? null;

describe("checkJson", () => {
  it.each([
    "0",
    "-0.5e+10",
    '"a string"',
    "true",
    "null",
    " [ ] ",
    "{}",
    '{"a": [1, {"b": null}], "c": "\\u00e9\\ud83d\\ude00\\n"}',
    '"é raw 😀"',
  ])("accepts %j", (text) => {
    expect(checkJson(text, true)).toBeNull();
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["{a:1}", "expected_key"],
    ['{"a" 1}', "expected_colon"],
    ['{"a":1 "b":2}', "expected_comma_or_brace"],
    ["[1 2]", "expected_comma_or_bracket"],
    ["[1,]", "expected_value"],
    ['{"a":1,}', "expected_key"],
    ["[1", "unexpected_end"],
    ['"open', "unexpected_end"],
    ["01", "trailing_text"],
    ["1.e5", "bad_number"],
    ["-", "unexpected_end"],
    ["+1", "expected_value"],
    ["NaN", "expected_value"],
    ["tru", "expected_value"],
    ["'a'", "expected_value"],
    ['"\\x"', "bad_escape"],
    ['"\\u12g4"', "bad_escape"],
    ['"a\tb"', "control_character"],
    ["{} {}", "trailing_text"],
    ['"\\ud83d"', "lone_surrogate"],
    ['"\\ude00"', "lone_surrogate"],
    ['"\\ud83d\\u0041"', "lone_surrogate"],
    ['"\\u0000"', "null_character"],
    ['{"\\u0000": 1}', "null_character"],
  ])("refuses %j as %s", (text, expected) => {
    expect(problem(text)).toBe(expected);
  });

  it("keeps \\u0000 and long numbers in json, which stores the text as written", () => {
    expect(problem('"\\u0000"', false)).toBeNull();
    expect(problem("1e200000", false)).toBeNull();
    // A lone surrogate is refused by both.
    expect(problem('"\\ud83d"', false)).toBe("lone_surrogate");
  });

  it("refuses numbers past numeric's limits in jsonb", () => {
    expect(problem("1e131071")).toBeNull();
    expect(problem("1e131072")).toBe("number_out_of_range");
    expect(problem(`0.${"0".repeat(16383)}`)).toBeNull();
    expect(problem(`0.${"0".repeat(16384)}`)).toBe("number_out_of_range");
    expect(problem("1e-16383")).toBeNull();
    expect(problem("1e-16384")).toBe("number_out_of_range");
    expect(problem("12.5e-16383")).toBe("number_out_of_range");
  });

  it("places the problem by line and column", () => {
    expect(checkJson('{\n  "a": 1,\n  "b" 2\n}', true)).toEqual({
      problem: "expected_colon",
      from: 18,
      to: 19,
      line: 3,
      column: 7,
    });
    expect(checkJson("[1,", true)).toMatchObject({ problem: "unexpected_end", from: 3, line: 1 });
  });

  it("walks deep nesting without overflowing the stack", () => {
    const depth = 100_000;
    expect(checkJson("[".repeat(depth) + "]".repeat(depth), true)).toBeNull();
    expect(problem("[".repeat(depth))).toBe("unexpected_end");
  });
});
