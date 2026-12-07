import type { Snippet } from "svelte";
import { getContext, setContext } from "svelte";

// The one slide-in panel a page may have open (F1). The host owns which panel shows; a panel that
// holds unsaved work says so through `dirty`, and the host asks before anything replaces or
// closes it.

export interface PanelSpec {
  /** Opening the panel with this id again keeps it, with no question asked. */
  id: string;
  title: string;
  description?: string;
  content: Snippet;
  /** True while the panel holds work that closing would lose. */
  dirty?: () => boolean;
  /**
   * Called once the panel has closed or been replaced; `current` already holds what replaced it,
   * so a component that opens several editors can tell a swap between its own from a close.
   */
  onClose?: () => void;
  /** "wide" for content laid out as tables, such as a table's structure; a phone ignores it. */
  size?: "default" | "wide";
}

/** What waits for the person's answer: another panel, or closing this one. */
type Pending = { kind: "replace"; next: PanelSpec } | { kind: "close" };

export class PanelHost {
  #current = $state.raw<PanelSpec | null>(null);
  #pending = $state.raw<Pending | null>(null);

  get current(): PanelSpec | null {
    return this.#current;
  }

  /** Whether the host is asking to discard unsaved changes. */
  get asking(): boolean {
    return this.#pending !== null;
  }

  open(spec: PanelSpec): void {
    const current = this.#current;
    if (current?.id === spec.id) return;
    if (current?.dirty?.()) {
      this.#pending = { kind: "replace", next: spec };
      return;
    }
    this.#swap(spec);
  }

  close(): void {
    if (!this.#current) return;
    if (this.#current.dirty?.()) {
      this.#pending = { kind: "close" };
      return;
    }
    this.#swap(null);
  }

  /** The person chose to lose the unsaved changes. */
  discard(): void {
    const pending = this.#pending;
    this.#pending = null;
    if (pending) this.#swap(pending.kind === "replace" ? pending.next : null);
  }

  /**
   * Closes the panel without asking: what held this host has gone, and the person already
   * answered the question for it (a nested host inside a panel the outer host closed).
   */
  dispose(): void {
    this.#pending = null;
    this.#swap(null);
  }

  /** The person chose to keep working in the open panel. */
  keep(): void {
    this.#pending = null;
  }

  #swap(next: PanelSpec | null): void {
    const before = this.#current;
    this.#current = next;
    before?.onClose?.();
  }
}

const KEY = Symbol("panel-host");

export const setPanelHost = (host: PanelHost = new PanelHost()): PanelHost => setContext(KEY, host);

/** The shell's panel host, for pages that open a panel. */
export const usePanelHost = (): PanelHost | undefined => getContext<PanelHost | undefined>(KEY);
