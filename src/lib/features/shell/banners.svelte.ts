import type { Snippet } from "svelte";
import { getContext, setContext, untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";

// One stack of banners under the header (F1). Any part of the page registers the banner its own
// state calls for and takes it back when that state ends; the region shows them in one fixed
// order, most serious first, so a new source cannot jump the queue.

/** Every banner the console can show, most serious first. The order is the display order (F1). */
export const BANNER_ORDER = [
  "impersonation",
  "support_session",
  "staff_support_session",
  "workspace_support_access",
  "read_only_connection",
  "access_unverified",
  "baseline_required",
  "drift_detected",
  "pending_changes",
  "plan_limit",
  "socket_reconnecting",
] as const;

type BannerKind = (typeof BANNER_ORDER)[number];

export interface Banner {
  /** Stable for one cause. A dismissed banner comes back only when its id changes. */
  id: string;
  kind: BannerKind;
  tone: "info" | "warning" | "danger";
  title: string;
  description?: string;
  /** Only when the cause allows it: a read-only view cannot be waved away while it lasts. */
  dismissible: boolean;
  /** Buttons or links for the banner's own next step. */
  actions?: Snippet;
}

const RANK = new Map<BannerKind, number>(BANNER_ORDER.map((kind, index) => [kind, index]));

export class BannerStack {
  #banners = $state.raw<readonly Banner[]>([]);
  #dismissed = new SvelteSet<string>();

  /** Show a banner until the returned function is called. Registering the same id replaces it. */
  register(banner: Banner): () => void {
    // Sources call this from an effect. Reading the list it writes would make that effect depend
    // on it and run again on every write (archive entry `svelte5-effect-self-reference-loop.md`).
    untrack(() => {
      this.#banners = [...this.#banners.filter((b) => b.id !== banner.id), banner];
    });
    return () =>
      untrack(() => {
        this.#banners = this.#banners.filter((b) => b !== banner);
      });
  }

  /** Hide a dismissible banner. A banner whose cause forbids it stays. */
  dismiss(id: string): void {
    if (this.#banners.find((b) => b.id === id)?.dismissible) this.#dismissed.add(id);
  }

  /** What the region shows, in display order. Ties keep the order they were registered in. */
  get visible(): Banner[] {
    return this.#banners
      .filter((b) => !this.#dismissed.has(b.id))
      .toSorted((a, b) => RANK.get(a.kind)! - RANK.get(b.kind)!);
  }
}

const KEY = Symbol("banners");

export const setBanners = (stack: BannerStack = new BannerStack()): BannerStack =>
  setContext(KEY, stack);

/** The shell's banner stack. Outside a shell it is `undefined`, and there is nowhere to show one. */
export const useBanners = (): BannerStack | undefined => getContext<BannerStack | undefined>(KEY);
