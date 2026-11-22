import type { Attachment } from "svelte/attachments";

/**
 * Fade and lift an element in the first time it scrolls into view.
 *
 * The server renders every element visible, and only this attachment, in the browser, holds one
 * back until it is seen. So a page without scripts, a crawler or a print shows all of it, and a
 * reader who asked the system for reduced motion gets no movement at all. The styles live in
 * `layout.css` under `[data-reveal]`.
 */
export function reveal(delayMs = 0): Attachment<HTMLElement> {
  return (node) => {
    if (
      typeof IntersectionObserver === "undefined" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    node.style.setProperty("--reveal-delay", `${delayMs}ms`);
    node.dataset.reveal = "pending";
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        node.dataset.reveal = "shown";
        observer.disconnect();
      },
      // Start a little before the element reaches the bottom edge, so it settles as it arrives.
      { rootMargin: "0px 0px -8% 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  };
}
