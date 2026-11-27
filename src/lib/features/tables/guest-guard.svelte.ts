import { browser } from "$app/env";

// A share-link guest may read table data but not take it away (Phase 4 task 57, D27; tables.md,
// "Guest UI Restrictions"). For a guest session, while the page is mounted: Ctrl/Cmd+P and
// Ctrl/Cmd+Shift+P are stopped, `window.print()` does nothing, and the print stylesheet hides the
// data and shows a notice instead (`GuestPrintGuard`). Leaving the page restores printing, and a
// member is never touched. The browser's own print menu and screenshots cannot be stopped; the
// print stylesheet still keeps the data off paper.

/** The keys that open printing: P with Ctrl or Cmd, with or without Shift. */
const isPrintShortcut = (event: KeyboardEvent): boolean =>
  (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "p";

/** Install the guards while `guest()` is true; call during a component's setup. */
export function useGuestGuard(guest: () => boolean): void {
  $effect(() => {
    if (!browser || !guest()) return;
    const original = window.print;
    const root = document.documentElement;
    const block = () => root.setAttribute("data-print-blocked", "");
    const onKeydown = (event: KeyboardEvent) => {
      if (!isPrintShortcut(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // A print the page could not stop (the browser's menu) still finds the data hidden.
    const onBeforePrint = block;

    window.print = () => {};
    block();
    window.addEventListener("keydown", onKeydown, { capture: true });
    window.addEventListener("beforeprint", onBeforePrint);
    return () => {
      window.print = original;
      root.removeAttribute("data-print-blocked");
      window.removeEventListener("keydown", onKeydown, { capture: true });
      window.removeEventListener("beforeprint", onBeforePrint);
    };
  });
}
