import type { Orientation, PositionedNode, PositionedTree } from "./layout";

/**
 * Keyboard navigation helpers over a positioned tree.
 *
 * All functions are pure and orientation-aware. Callers (SeriesTreeCanvas) map
 * arrow keys → semantic directions (parent / child / prev-sibling / next-sibling)
 * via `resolveArrowKey`, then hand the current node id to one of the walk
 * helpers below to get the id of the node to focus next.
 *
 * External-base stubs are skipped: they aren't selectable series, so the tree
 * walk jumps over them when navigating between real nodes.
 */

export type NavDirection = "parent" | "child" | "prev-sibling" | "next-sibling";

/**
 * Translate an arrow-key + orientation combination into a semantic direction.
 * `null` when the key isn't a navigable arrow, so callers can bail without
 * consuming the event.
 *
 * TB / BT: ↑/↓ walk depth, ←/→ walk siblings.
 * LR / RL: ←/→ walk depth (flipped in RL so the visual arrow still points
 *          "away from the parent"), ↑/↓ walk siblings.
 */
export function resolveArrowKey(key: string, orientation: Orientation): NavDirection | null {
  switch (orientation) {
    case "TB":
      if (key === "ArrowUp") return "parent";
      if (key === "ArrowDown") return "child";
      if (key === "ArrowLeft") return "prev-sibling";
      if (key === "ArrowRight") return "next-sibling";
      return null;
    case "BT":
      if (key === "ArrowUp") return "child";
      if (key === "ArrowDown") return "parent";
      if (key === "ArrowLeft") return "prev-sibling";
      if (key === "ArrowRight") return "next-sibling";
      return null;
    case "LR":
      if (key === "ArrowLeft") return "parent";
      if (key === "ArrowRight") return "child";
      if (key === "ArrowUp") return "prev-sibling";
      if (key === "ArrowDown") return "next-sibling";
      return null;
    case "RL":
      if (key === "ArrowLeft") return "child";
      if (key === "ArrowRight") return "parent";
      if (key === "ArrowUp") return "prev-sibling";
      if (key === "ArrowDown") return "next-sibling";
      return null;
  }
}

interface Indexed {
  byId: Map<string, PositionedNode>;
  childrenOf: Map<string, PositionedNode[]>;
  roots: PositionedNode[];
}

/**
 * Build parent / children / roots indices once per tree so downstream walks
 * are O(1) per hop.
 */
export function indexTree(tree: PositionedTree): Indexed {
  const byId = new Map<string, PositionedNode>();
  for (const n of tree.nodes) byId.set(n.id, n);
  const childrenOf = new Map<string, PositionedNode[]>();
  for (const n of tree.nodes) {
    if (n.parentId == null) continue;
    const arr = childrenOf.get(n.parentId);
    if (arr) arr.push(n);
    else childrenOf.set(n.parentId, [n]);
  }
  const roots: PositionedNode[] = [];
  for (const n of tree.nodes) if (n.parentId == null) roots.push(n);
  // Deterministic sibling / root order: by canonical (x, y) so keyboard nav
  // matches what the user sees on screen regardless of paint order.
  const byPosition = (a: PositionedNode, b: PositionedNode): number =>
    a.x === b.x ? a.y - b.y : a.x - b.x;
  for (const arr of childrenOf.values()) arr.sort(byPosition);
  roots.sort(byPosition);
  return { byId, childrenOf, roots };
}

/**
 * Skip external-base stubs when returning a navigation target — they aren't
 * selectable series. If the direct hit is a stub, try its first real
 * descendant so `parent` on a first-level child still lands somewhere useful.
 */
function firstReal(node: PositionedNode | undefined, index: Indexed): string | null {
  if (!node) return null;
  if (!node.isExternalBase) return node.id;
  const kids = index.childrenOf.get(node.id) ?? [];
  for (const k of kids) if (!k.isExternalBase) return k.id;
  return null;
}

/**
 * Walk one hop in `direction` from `fromId` within `index`, returning the id
 * to focus next or `null` if there's nowhere to go.
 */
export function stepFrom(fromId: string, direction: NavDirection, index: Indexed): string | null {
  const current = index.byId.get(fromId);
  if (!current) return null;

  if (direction === "parent") {
    if (current.parentId == null) return null;
    const parent = index.byId.get(current.parentId);
    return firstReal(parent, index);
  }

  if (direction === "child") {
    const kids = index.childrenOf.get(current.id) ?? [];
    for (const k of kids) if (!k.isExternalBase) return k.id;
    return null;
  }

  // Sibling nav: siblings share a parent (or are both roots for parent=null).
  const siblings =
    current.parentId == null ? index.roots : (index.childrenOf.get(current.parentId) ?? []);
  const idx = siblings.indexOf(current);
  if (idx === -1) return null;
  const step = direction === "prev-sibling" ? -1 : 1;
  for (let i = idx + step; i >= 0 && i < siblings.length; i += step) {
    if (!siblings[i].isExternalBase) return siblings[i].id;
  }
  return null;
}

/**
 * Convenience: sibling step from `[` / `]`. Returns the same result as
 * `stepFrom(id, "next-sibling" | "prev-sibling", index)` — kept as its own
 * name so the caller reads at the abstraction level of the shortcut.
 */
export function nextSibling(fromId: string, index: Indexed): string | null {
  return stepFrom(fromId, "next-sibling", index);
}

export function prevSibling(fromId: string, index: Indexed): string | null {
  return stepFrom(fromId, "prev-sibling", index);
}

/**
 * Find the first real (non-external-base) node in the tree so `a` (jump-to-
 * active) has a sensible target when no active series is set — falls back to
 * the first root of the tree.
 */
export function firstFocusable(index: Indexed): string | null {
  for (const root of index.roots) {
    const id = firstReal(root, index);
    if (id) return id;
  }
  return null;
}

/**
 * Ancestor + descendant closure of a series id, used by the right-click
 * "focus subtree" scope (plan § 6.1). Includes the node itself. External-base
 * stubs skip themselves — they aren't part of the focused topology — but
 * their descendants remain reachable via child links.
 */
export function subtreeClosure(fromId: string, index: Indexed): Set<string> {
  // Plain Set: pure function of an index snapshot; the caller wraps the
  // result in a $derived, so per-key reactivity isn't needed.
  const out = new Set<string>();
  const start = index.byId.get(fromId);
  if (!start || start.isExternalBase) return out;

  // Ancestors: walk up parents until root.
  let current: PositionedNode | undefined = start;
  while (current) {
    if (!current.isExternalBase) out.add(current.id);
    current = current.parentId ? index.byId.get(current.parentId) : undefined;
  }

  // Descendants: BFS down children from the start node.
  const queue: PositionedNode[] = [start];
  while (queue.length > 0) {
    const n = queue.shift()!;
    if (!n.isExternalBase) out.add(n.id);
    const kids = index.childrenOf.get(n.id) ?? [];
    for (const k of kids) queue.push(k);
  }

  return out;
}
