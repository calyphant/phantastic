import { describe, expect, it } from "vitest";
import { localeOptions, nativeLanguageName } from "./locale";

describe("locale helpers", () => {
  it("names a language in itself", () => {
    expect(nativeLanguageName("de")).toBe("Deutsch");
    expect(nativeLanguageName("en")).toBe("English");
  });

  it("marks exactly the current locale", () => {
    const options = localeOptions(["en", "de"], "de");
    expect(options.map((o) => o.current)).toEqual([false, true]);
    expect(options.map((o) => o.locale)).toEqual(["en", "de"]);
  });
});
