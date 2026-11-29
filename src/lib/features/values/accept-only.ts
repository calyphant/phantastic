import type { Attachment } from "svelte/attachments";
import type { TypingRule } from "#lib/domain/values/typing.ts";

// Keeps a text box to what its column can hold while it is typed (`typing.ts`). A key or a paste
// that breaks the rule is not taken: `beforeinput` is cancelled, so the character never shows.
// Text from an input method cannot be cancelled that way, so `input` puts back the last text the
// rule took, before the editor's own handler sees it. Deleting is always allowed; what is left is
// judged by the field's check. A refusal marks the box for a moment (`data-refused`) and is read
// out in one shared polite live region, so it is seen and heard, not silently swallowed.

const FLASH_MS = 700;
let region: HTMLElement | null = null;

function say(message: string) {
  if (!region || !region.isConnected) {
    region = document.createElement("div");
    region.setAttribute("aria-live", "polite");
    region.setAttribute("role", "status");
    region.className = "sr-only";
    region.dataset.testid = "typing-refused";
    document.body.appendChild(region);
  }
  // Cleared first, so the same refusal twice in a row is read twice.
  region.textContent = "";
  const target = region;
  requestAnimationFrame(() => (target.textContent = message));
}

/** Keep an input to `rule`, saying `message` when a key or a paste is refused. */
export function acceptOnly(rule: TypingRule | null, message: string): Attachment<HTMLInputElement> {
  return (node) => {
    if (!rule) return;
    let last = node.value;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const refuse = () => {
      node.dataset.refused = "";
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => delete node.dataset.refused, FLASH_MS);
      say(message);
    };

    const onBeforeInput = (event: InputEvent) => {
      if (!event.inputType.startsWith("insert")) return;
      const raw = event.data ?? event.dataTransfer?.getData("text/plain") ?? "";
      const pasted = event.inputType === "insertFromPaste" || event.inputType === "insertFromDrop";
      // A copied value often carries a space or a line break at its ends; those are dropped.
      const data = pasted ? raw.trim() : raw;
      const start = node.selectionStart ?? node.value.length;
      const end = node.selectionEnd ?? start;
      const next = node.value.slice(0, start) + data + node.value.slice(end);
      if (!rule(next)) {
        event.preventDefault();
        refuse();
        return;
      }
      if (data !== raw) {
        event.preventDefault();
        node.setRangeText(data, start, end, "end");
        node.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: event.inputType }));
      }
    };

    const onInput = (event: Event) => {
      if (rule(node.value)) {
        last = node.value;
        return;
      }
      // Not cancellable before it landed (an input method): put the last good text back and keep
      // the editor from seeing the refused one.
      const caret = Math.max(
        0,
        (node.selectionStart ?? last.length) - (node.value.length - last.length)
      );
      node.value = last;
      node.setSelectionRange(caret, caret);
      event.stopImmediatePropagation();
      refuse();
    };

    const onFocus = () => (last = node.value);

    node.addEventListener("beforeinput", onBeforeInput);
    // Capture, so this runs before any `input` listener the editor put on the same element.
    node.addEventListener("input", onInput, true);
    node.addEventListener("focus", onFocus);
    return () => {
      node.removeEventListener("beforeinput", onBeforeInput);
      node.removeEventListener("input", onInput, true);
      node.removeEventListener("focus", onFocus);
      if (timer) clearTimeout(timer);
      delete node.dataset.refused;
    };
  };
}
