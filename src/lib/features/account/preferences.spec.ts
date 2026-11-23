import { describe, expect, it } from "vitest";
import { defaultPreferences } from "#lib/testing/api/fixtures/account.ts";
import { draftOf, preferencesPatch, schemaProblem } from "./preferences.ts";

describe("preferencesPatch (task 34)", () => {
  it("is empty when nothing changed", () => {
    expect(preferencesPatch(defaultPreferences, draftOf(defaultPreferences))).toEqual({});
  });

  it("holds only the changed keys, nested ones likewise", () => {
    const draft = draftOf(defaultPreferences);
    draft.theme = "dark";
    draft.notifications.platform_updates = true;
    expect(preferencesPatch(defaultPreferences, draft)).toEqual({
      theme: "dark",
      notifications: { platform_updates: true },
    });
  });

  it("keeps a key from a newer server out of the form and out of the patch", () => {
    const newer = {
      ...defaultPreferences,
      editor_font: "mono",
      notifications: { ...defaultPreferences.notifications, sms: true },
    } as typeof defaultPreferences;
    const draft = draftOf(newer);
    expect(draft).not.toHaveProperty("editor_font");
    expect(draft.notifications).not.toHaveProperty("sms");
    expect(draft).not.toHaveProperty("query_limit");
    draft.show_row_counts = false;
    expect(preferencesPatch(newer, draft)).toEqual({ show_row_counts: false });
  });
});

describe("schemaProblem", () => {
  it.each([
    ["", "empty"],
    ["a".repeat(64), "too_long"],
    ["bad\u0001", "characters"],
    ["public", null],
    ["a".repeat(63), null],
  ])("%j: %s", (value, expected) => {
    expect(schemaProblem(value)).toBe(expected);
  });
});
