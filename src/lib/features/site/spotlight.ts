import type { Attachment } from "svelte/attachments";

/**
 * Report when an element crosses the middle of the viewport, so a page can mark which of a run of
 * sections the reader is on (the domain pages' contents rail).
 *
 * Only the band around the middle counts, so exactly one long section is "current" at a time and
 * the mark moves when the reader's eyes would. Without `IntersectionObserver` (the server, an old
 * browser) nothing is reported and the page keeps its first section marked.
 */
export function spotlight(onEnter: () => void): Attachment<HTMLElement> {
  return (node) => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onEnter();
      },
      // The document as root, not the implicit one: inside a frame the implicit root is the top
      // window's viewport, and the band would sit around the wrong middle.
      { root: node.ownerDocument, rootMargin: "-45% 0px -45% 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  };
}
