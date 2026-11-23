import { describe, expect, it } from "vitest";
import { emailProblem, isToken, nameProblem } from "./identity.ts";

describe("emailProblem", () => {
  it.each(["ada@example.com", "a.b+tag@sub.example.co.uk", "x_y-z@ex-ample.io"])(
    "accepts %s",
    (v) => expect(emailProblem(v)).toBeNull()
  );
  it.each([
    ["", "empty"],
    ["ada", "format"],
    ["ada@", "format"],
    ["@example.com", "format"],
    ["ada@example", "format"],
    ["ada@example.c", "format"],
    ["ada@@example.com", "format"],
    ["a..b@example.com", "format"],
    [".ab@example.com", "format"],
    ["ab.@example.com", "format"],
    ["ada@-example.com", "format"],
    ["ada@example..com", "format"],
    ["ad a@example.com", "format"],
    ["ada@exam ple.com", "format"],
    ["a".repeat(250) + "@e.com", "too_long"],
  ])("rejects %j as %s", (v, problem) => expect(emailProblem(v)).toBe(problem));
});

describe("nameProblem", () => {
  it("accepts ordinary names, including non-Latin ones", () => {
    for (const v of ["Ada Lovelace", "李小龍", "Zoë O'Brien-Smith"])
      expect(nameProblem(v)).toBeNull();
  });
  it("rejects empty, over-long and control or direction-override characters", () => {
    expect(nameProblem("   ")).toBe("empty");
    expect(nameProblem("x".repeat(121))).toBe("too_long");
    expect(nameProblem("Ada\u0000")).toBe("characters");
    expect(nameProblem("Ada‮Lovelace")).toBe("characters");
  });
});

describe("isToken", () => {
  it("matches the API's pattern", () => {
    expect(isToken("oREfVY3k5dRr1FQ6Pc8g7nV1V0pGmF0GgNv5TQ")).toBe(true);
    expect(isToken("bad.token")).toBe(false);
    expect(isToken("")).toBe(false);
    expect(isToken("a".repeat(129))).toBe(false);
    expect(isToken(null)).toBe(false);
  });
});
