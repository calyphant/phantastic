import { describe, expect, it } from "vitest";
import { m } from "#paraglide/messages.js";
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

  // The plural rule lives in the message, so a language with other plural forms needs no code.
  it("picks the plural form the language asks for", () => {
    expect(m.limit_days({ count: 1 }, { locale: "de" })).toBe("1 Tag");
    expect(m.limit_days({ count: 2 }, { locale: "de" })).toBe("2 Tage");
    expect(m.limit_days({ count: 1 }, { locale: "en" })).toBe("1 day");
  });
});
