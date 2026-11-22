import { describe, expect, it } from "vitest";
import { DIGITS, generatePassword, LOWER, SYMBOLS, UPPER } from "./generate.ts";
import { checksOf, problemsOf } from "./policy.ts";
import { strengthOf } from "./strength.ts";
import { suggestPassword } from "./suggest.ts";

describe("generatePassword", () => {
  it("makes 12 characters holding a lowercase, an uppercase, a digit and a symbol, every time", () => {
    for (let i = 0; i < 500; i++) {
      const password = generatePassword();
      expect(password).toHaveLength(12);
      expect([...password].some((c) => LOWER.includes(c))).toBe(true);
      expect([...password].some((c) => UPPER.includes(c))).toBe(true);
      expect([...password].some((c) => DIGITS.includes(c))).toBe(true);
      expect([...password].some((c) => SYMBOLS.includes(c))).toBe(true);
      expect(problemsOf(password)).toEqual([]);
    }
  });

  it("does not repeat itself", () => {
    const seen = new Set(Array.from({ length: 200 }, () => generatePassword()));
    expect(seen.size).toBe(200);
  });

  it("draws every character from the random source without bias (rejection sampling)", () => {
    // A source that returns only values the sampler must redraw (>= the largest multiple of the
    // pool size) first, then a valid one: the output is still valid and the loop ends.
    let calls = 0;
    const random = (bytes: Uint8Array) => {
      bytes[0] = calls++ < 3 ? 255 : 7;
      return bytes;
    };
    expect(generatePassword(12, random)).toHaveLength(12);
  });

  it("refuses a length that cannot hold the four classes", () => {
    expect(() => generatePassword(3)).toThrow(RangeError);
  });
});

describe("problemsOf", () => {
  it("accepts a password with all four classes and 8 or more characters", () => {
    expect(problemsOf("Tr1cky#Pass")).toEqual([]);
  });
  it("lists each missing class", () => {
    expect(problemsOf("abcdefgh")).toEqual(["upper", "digit", "symbol"]);
    expect(problemsOf("Ab1#")).toEqual(["length"]);
  });
  it("refuses leading or trailing whitespace, common words, long repeats and the email's name", () => {
    expect(problemsOf(" Tr1cky#Pass")).toContain("whitespace");
    expect(problemsOf("Password1!")).toContain("common");
    expect(problemsOf("Aaaaa1!x")).toContain("repeats");
    expect(problemsOf("Ada.L0velace!", "ada.l0velace@example.com")).toContain("contains_email");
    expect(problemsOf("Zq1#" + "x".repeat(130))).toContain("too_long");
  });
  it("counts a non-ASCII letter as a letter and punctuation as a symbol", () => {
    expect(checksOf("éÉ1!aaaa")).toMatchObject({
      lower: true,
      upper: true,
      digit: true,
      symbol: true,
    });
  });
});

describe("strengthOf", () => {
  it("is 0 for nothing and 1 for a short or refused password", () => {
    expect(strengthOf("").level).toBe(0);
    expect(strengthOf("Ab1#").level).toBe(1);
    expect(strengthOf("Password1!").level).toBe(1);
  });
  it("rises with length and variety", () => {
    const levels = ["abcdefgh", "Abcdefg1x", "Tr1cky#Pass", "v7$Kq!m2Xz#9"].map(
      (p) => strengthOf(p).level
    );
    expect(levels).toEqual([...levels].sort());
    expect(levels[0]).toBeLessThan(levels[3]!);
  });
  it("rates a generated password strong", () => {
    for (let i = 0; i < 50; i++)
      expect(strengthOf(generatePassword()).level).toBeGreaterThanOrEqual(3);
  });
  it("does not count runs and repeats as variety", () => {
    expect(strengthOf("Abcd1234!!!!").level).toBeLessThan(4);
  });
});

describe("suggestPassword", () => {
  it("offers a 12 character password the bar rates Strong", () => {
    for (let i = 0; i < 200; i++) {
      const password = suggestPassword();
      expect(password).toHaveLength(12);
      expect(strengthOf(password).level).toBe(4);
    }
  });
});
