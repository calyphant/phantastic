import {
  elementScroll,
  observeElementOffset,
  observeElementRect,
  Virtualizer,
  type ScrollToOptions,
} from "@tanstack/svelte-virtual";
import { untrack } from "svelte";

interface RowOptions {
  count: number;
  scrollElement: HTMLElement | undefined;
  rowHeight: number;
  overscan: number;
}

/**
 * The TanStack virtualizer as rune state. The package's own `createVirtualizer` publishes the same
 * instance through a store on every change, and a rune read of a store (`fromStore`) compares by
 * identity, so scrolling never redrew the rows. Here a counter changes instead. Call it during
 * component initialisation: it mounts and tears down with the component.
 */
export function createRowVirtualizer(options: () => RowOptions) {
  let version = $state(0);
  const bump = () => (version += 1);
  const initial = untrack(options);

  const virtualizer = new Virtualizer<HTMLElement, HTMLElement>({
    count: initial.count,
    getScrollElement: () => untrack(options).scrollElement ?? null,
    estimateSize: () => untrack(options).rowHeight,
    overscan: initial.overscan,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: bump,
  });

  $effect(() => virtualizer._didMount());

  $effect(() => {
    const next = options();
    untrack(() => {
      virtualizer.setOptions({
        ...virtualizer.options,
        count: next.count,
        overscan: next.overscan,
        estimateSize: () => next.rowHeight,
      });
      // Attaches a newly bound scroll element and measures; a new count with the same range
      // fires no `onChange`, so the redraw is asked for here.
      virtualizer._willUpdate();
      bump();
    });
  });

  return {
    get items() {
      void version;
      return virtualizer.getVirtualItems();
    },
    get totalSize() {
      void version;
      return virtualizer.getTotalSize();
    },
    scrollToIndex: (index: number, scroll?: ScrollToOptions) =>
      virtualizer.scrollToIndex(index, scroll),
  };
}
