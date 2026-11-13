/**
 * Shape-tolerant normalizers for the simulation inspector modal.
 *
 * The simulate contract types these payloads as opaque
 * (`Record<string, unknown>` / `unknown[]`), so the inspector cannot rely on
 * named fields. Every helper below degrades to a compact JSON string instead
 * of throwing on unexpected shapes.
 */

export interface SchemaRow {
  name: string;
  kind: string;
  summary: string;
  raw: unknown;
}

export interface MappingRow {
  index: number;
  object: string;
  source: string;
  detail: string;
}

export interface KeyValueRow {
  key: string;
  display: string;
  raw: unknown;
  status: "pass" | "fail" | "warn" | "neutral";
}

export interface DependencyRow {
  node: string;
  dependencies: string[];
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  return `${text.slice(0, max - 1)}…`;
}

export function formatCell(value: unknown, max = 120): string {
  if (typeof value === "string") return truncate(value, max);
  if (typeof value === "number" || typeof value === "boolean" || value === null) {
    return String(value);
  }
  try {
    return truncate(JSON.stringify(value) ?? String(value), max);
  } catch {
    return String(value);
  }
}

/**
 * Humanize a backend machine string for badge/label display:
 * `rolled_back` → `Rolled back`. Identifiers (keys, ids, versions) must
 * keep rendering verbatim — only pass values meant for human eyes.
 */
export function humanizeLabel(value: unknown): string {
  if (typeof value !== "string") return formatCell(value);
  const words = value.replace(/_/g, " ").trim().replace(/\s+/g, " ");
  if (!words) return "—";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function pickString(rec: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = rec[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return null;
}

export function inferObjectKind(value: unknown): string {
  if (Array.isArray(value)) return "list";
  if (!isRecord(value)) return typeof value;
  return pickString(value, ["kind", "target_kind", "object_type", "type"]) ?? "object";
}

export function summarizeValue(value: unknown): string {
  if (typeof value === "string") return truncate(value, 120);
  if (Array.isArray(value)) {
    if (value.length === 0) return "Empty list";
    return `${value.length} item(s) · ${truncate(formatCell(value[0], 60), 60)}${value.length > 1 ? " …" : ""}`;
  }
  if (!isRecord(value)) return formatCell(value);
  const keys = Object.keys(value);
  if (keys.length === 0) return "Empty object";
  return `${keys.length} field(s) · ${keys.slice(0, 4).join(", ")}${keys.length > 4 ? " …" : ""}`;
}

export function projectSchemaRows(state: Record<string, unknown>): SchemaRow[] {
  return Object.entries(state ?? {}).map(([name, value]) => ({
    name,
    kind: inferObjectKind(value),
    summary: summarizeValue(value),
    raw: value,
  }));
}

function labelMappingTarget(item: unknown, fallback: string): { object: string; source: string } {
  if (typeof item === "string") return { object: item, source: "—" };
  if (!isRecord(item)) return { object: fallback, source: "—" };
  const object = pickString(item, ["object", "object_name", "target", "name"]) ?? fallback;
  const source =
    pickString(item, ["migration_id", "migration", "version", "label", "source", "id"]) ?? "—";
  return { object, source };
}

export function sourceMappingRows(mappings: unknown[]): MappingRow[] {
  return (mappings ?? []).map((item, index) => {
    const { object, source } = labelMappingTarget(item, `#${index + 1}`);
    return { index, object, source, detail: formatCell(item, 160) };
  });
}

const NEGATIVE_KEY_TOKENS = [
  "unsupported",
  "uncertain",
  "incomplete",
  "invalid",
  "error",
  "fail",
  "missing",
  "warn",
  "conflict",
  "unresolved",
  "block",
  "risk",
  "degraded",
] as const;

/**
 * Negative-polarity keys name something bad (`unsupported_sql_present`,
 * `uncertain_state_present`, `unsupported_or_uncertain_state`). For those,
 * `false` / empty is the good state and `true` / non-empty is the bad state.
 * Positive keys (`complete`, `valid`, …) keep the default polarity.
 */
export function isNegativePolarityKey(key: string): boolean {
  const normalized = key.trim().toLowerCase();
  return NEGATIVE_KEY_TOKENS.some((token) => normalized.includes(token));
}

/**
 * Status cue for key-value rows. Only backend-explicit signals map to a
 * status: booleans (with negative-polarity keys flipped), counts, and
 * empty/non-empty arrays. Strings and nested values stay neutral — the
 * contract never defines what e.g. "partial" or "low" mean for these
 * fields, so guessing pass/fail from prose would invent semantics the
 * backend didn't declare.
 */
export function statusForValue(value: unknown, key?: string): KeyValueRow["status"] {
  if (Array.isArray(value)) return value.length === 0 ? "pass" : "warn";
  if (typeof value === "boolean") {
    if (key !== undefined && isNegativePolarityKey(key)) return value ? "fail" : "pass";
    return value ? "pass" : "fail";
  }
  if (typeof value === "number") return value === 0 ? "pass" : "warn";
  return "neutral";
}

export function keyValueRows(record: Record<string, unknown>): KeyValueRow[] {
  return Object.entries(record ?? {}).map(([key, value]) => ({
    key,
    display: formatCell(value, 160),
    raw: value,
    status: statusForValue(value, key),
  }));
}

function toDependencyList(value: unknown): string[] {
  if (typeof value === "string") return value ? [value] : [];
  if (Array.isArray(value)) {
    const out: string[] = [];
    for (const item of value) {
      if (typeof item === "string" && item) out.push(item);
      else if (isRecord(item)) {
        const label = pickString(item, ["name", "object", "id", "target"]);
        out.push(label ?? formatCell(item, 80));
      } else if (item !== null && item !== undefined) out.push(formatCell(item, 80));
    }
    return out;
  }
  if (isRecord(value)) {
    const nested = pickString(value, ["depends_on", "dependency", "target", "name"]);
    if (nested) return [nested];
    const keys = Object.keys(value);
    if (keys.length > 0 && keys.every((k) => typeof value[k] === "boolean")) {
      return keys.filter((k) => value[k] === true);
    }
    return [formatCell(value, 80)];
  }
  if (value === null || value === undefined) return [];
  return [formatCell(value, 80)];
}

function labelOf(value: unknown, fallback: string): string {
  if (typeof value === "string" && value) return value;
  if (isRecord(value)) {
    const label = pickString(value, ["name", "object", "source", "from", "target", "to", "id"]);
    if (label) return label;
  }
  if (value !== null && value !== undefined) {
    const text = formatCell(value, 80);
    if (text) return text;
  }
  return fallback;
}

/** Parse one edge-list item into [from, to]. Null when unparseable. */
function parseEdge(item: unknown): [string, string] | null {
  if (Array.isArray(item)) {
    if (item.length < 2) return null;
    const from = labelOf(item[0], "");
    const to = labelOf(item[1], "");
    return from && to ? [from, to] : null;
  }
  if (!isRecord(item)) return null;
  const from = pickString(item, ["source", "from", "object", "name", "node"]);
  const to = pickString(item, ["target", "to", "depends_on", "dependency"]);
  return from && to ? [from, to] : null;
}

function edgeListRows(items: unknown[]): DependencyRow[] {
  const grouped = new Map<string, string[]>();
  const orphans: string[] = [];
  items.forEach((item) => {
    const edge = parseEdge(item);
    if (!edge) {
      if (item !== null && item !== undefined) orphans.push(formatCell(item, 120));
      return;
    }
    const [from, to] = edge;
    const deps = grouped.get(from);
    if (deps) {
      if (!deps.includes(to)) deps.push(to);
    } else {
      grouped.set(from, [to]);
    }
  });
  const rows: DependencyRow[] = [...grouped].map(([node, dependencies]) => ({
    node,
    dependencies,
  }));
  // Never silently drop items the parser didn't understand.
  orphans.forEach((detail, i) => {
    rows.push({ node: `#${i + 1}`, dependencies: [detail] });
  });
  return rows;
}

const EDGE_WRAPPER_KEYS = ["edges", "dependencies", "links"] as const;

export function dependencyRows(graph: unknown): DependencyRow[] {
  if (Array.isArray(graph)) return edgeListRows(graph);
  if (isRecord(graph)) {
    const keys = Object.keys(graph);
    // Single-key `{ edges: [...] }` wrappers render as the edge list itself.
    if (keys.length === 1 && (EDGE_WRAPPER_KEYS as readonly string[]).includes(keys[0])) {
      const inner = graph[keys[0]];
      if (Array.isArray(inner)) return edgeListRows(inner);
    }
    return Object.entries(graph).map(([node, value]) => ({
      node,
      dependencies: toDependencyList(value),
    }));
  }
  if (graph === null || graph === undefined) return [];
  // Primitive payloads (a count, a status string) still render as one row
  // rather than dropping to the empty state while Raw JSON shows data.
  return [{ node: "dependency_graph", dependencies: [formatCell(graph, 120)] }];
}

export interface GraphNodeRow {
  id: string;
  label: string;
  kind: string;
  migration: string;
}

export interface GraphEdgeRow {
  from: string;
  fromLabel: string;
  relationship: string;
  to: string;
  toLabel: string;
}

function graphNodeLabel(node: Record<string, unknown>, fallback: string): string {
  return pickString(node, ["label", "name", "id"]) ?? fallback;
}

function nodeIdLabels(graph: Record<string, unknown>): Map<string, string> {
  const labels = new Map<string, string>();
  const nodes = graph["nodes"];
  if (!Array.isArray(nodes)) return labels;
  nodes.forEach((item, index) => {
    if (!isRecord(item)) return;
    const id = pickString(item, ["id"]) ?? `#${index + 1}`;
    labels.set(id, graphNodeLabel(item, id));
  });
  return labels;
}

export function graphNodeRows(graph: unknown): GraphNodeRow[] {
  if (!isRecord(graph) || !Array.isArray(graph["nodes"])) return [];
  return graph["nodes"].map((item, index) => {
    const fallback = `#${index + 1}`;
    if (!isRecord(item)) {
      return { id: fallback, label: formatCell(item, 120), kind: "unknown", migration: "—" };
    }
    const id = pickString(item, ["id"]) ?? fallback;
    return {
      id,
      label: graphNodeLabel(item, id),
      kind: pickString(item, ["kind"]) ?? "unknown",
      migration: pickString(item, ["migration_id", "migration"]) ?? "—",
    };
  });
}

export function graphEdgeRows(graph: unknown): GraphEdgeRow[] {
  if (!isRecord(graph) || !Array.isArray(graph["edges"])) return [];
  const labels = nodeIdLabels(graph);
  return graph["edges"].map((item, index) => {
    if (!isRecord(item)) {
      const text = formatCell(item, 120);
      return { from: `#${index + 1}`, fromLabel: text, relationship: "—", to: "", toLabel: "" };
    }
    const from = pickString(item, ["from_node_id", "from", "source"]) ?? `#${index + 1}`;
    const to = pickString(item, ["to_node_id", "to", "target"]) ?? "";
    return {
      from,
      fromLabel: labels.get(from) ?? from,
      relationship: pickString(item, ["relationship", "type", "kind"]) ?? "—",
      to,
      toLabel: to ? (labels.get(to) ?? to) : "",
    };
  });
}

export function countDependencyItems(graph: unknown): number {
  if (isRecord(graph)) {
    const nodes = graph["nodes"];
    const edges = graph["edges"];
    if (Array.isArray(nodes) || Array.isArray(edges)) {
      return (Array.isArray(nodes) ? nodes.length : 0) + (Array.isArray(edges) ? edges.length : 0);
    }
  }
  return dependencyRows(graph).length;
}

export function filterRows<T>(rows: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...rows];
  return rows.filter((row) => {
    try {
      return JSON.stringify(row).toLowerCase().includes(needle);
    } catch {
      return String(row).toLowerCase().includes(needle);
    }
  });
}
