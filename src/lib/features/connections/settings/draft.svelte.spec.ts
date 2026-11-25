import { flushSync } from "svelte";
import { afterEach, describe, expect, it } from "vitest";
import { createDraft } from "./draft.svelte.ts";

describe("createDraft", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  function setup(initial: string) {
    const source = $state({ value: initial });
    let draft!: ReturnType<typeof createDraft<string>>;
    cleanup = $effect.root(() => {
      draft = createDraft(() => source.value);
    });
    flushSync();
    return { source, draft };
  }

  it("starts from the stored value and keeps what is typed", () => {
    const { draft } = setup("Production");
    expect(draft.value).toBe("Production");
    draft.value = "Prod";
    flushSync();
    expect(draft.value).toBe("Prod");
    expect(draft.overwritten).toBe(false);
  });

  it("follows a stored change under an untouched field, with no notice", () => {
    const { source, draft } = setup("Production");
    source.value = "Renamed";
    flushSync();
    expect(draft.value).toBe("Renamed");
    expect(draft.overwritten).toBe(false);
  });

  it("replaces an edit when the stored value changes, and says so", () => {
    const { source, draft } = setup("Production");
    draft.value = "Mine";
    source.value = "Theirs";
    flushSync();
    expect(draft.value).toBe("Theirs");
    expect(draft.overwritten).toBe(true);
    draft.dismiss();
    expect(draft.overwritten).toBe(false);
  });

  it("gives no notice when the stored value becomes what was typed (an own save)", () => {
    const { source, draft } = setup("Production");
    draft.value = "Saved";
    source.value = "Saved";
    flushSync();
    expect(draft.value).toBe("Saved");
    expect(draft.overwritten).toBe(false);
  });

  it("leaves the draft alone when a refetch keeps the same value", () => {
    const { source, draft } = setup("Production");
    draft.value = "Typing";
    source.value = "Production";
    flushSync();
    expect(draft.value).toBe("Typing");
  });
});
