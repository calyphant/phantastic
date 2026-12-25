// Normalises Postgres `EXPLAIN (FORMAT JSON)` payloads into typed recursive nodes while tolerating
// null or unexpected server shapes without inventing advice (Phase 7 D12, C43).

export interface PlanBuffers {
  sharedHit: number | null;
  sharedRead: number | null;
  sharedDirtied: number | null;
  sharedWritten: number | null;
  localHit: number | null;
  localRead: number | null;
  tempRead: number | null;
  tempWritten: number | null;
}

export interface PlanNode {
  id: string;
  nodeType: string;
  relation: string | null;
  alias: string | null;
  indexName: string | null;
  joinType: string | null;
  startupCost: number | null;
  totalCost: number | null;
  planRows: number | null;
  planWidth: number | null;
  actualStartupTime: number | null;
  actualTotalTime: number | null;
  actualRows: number | null;
  actualLoops: number | null;
  filters: string[];
  buffers: PlanBuffers | null;
  children: PlanNode[];
}

export interface ParsedPlan {
  roots: PlanNode[];
  planningTimeMs: number | null;
  executionTimeMs: number | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const str = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 ? value : null;

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

function readBuffers(node: Record<string, unknown>): PlanBuffers | null {
  const buffers: PlanBuffers = {
    sharedHit: num(node["Shared Hit Blocks"]),
    sharedRead: num(node["Shared Read Blocks"]),
    sharedDirtied: num(node["Shared Dirtied Blocks"]),
    sharedWritten: num(node["Shared Written Blocks"]),
    localHit: num(node["Local Hit Blocks"]),
    localRead: num(node["Local Read Blocks"]),
    tempRead: num(node["Temp Read Blocks"]),
    tempWritten: num(node["Temp Written Blocks"]),
  };
  return Object.values(buffers).some((v) => v !== null) ? buffers : null;
}

const FILTER_KEYS = [
  "Filter",
  "Index Cond",
  "Recheck Cond",
  "Hash Cond",
  "Merge Cond",
  "Join Filter",
  "One-Time Filter",
] as const;

function readNode(raw: unknown, id: string): PlanNode | null {
  if (!isRecord(raw)) return null;
  const nodeType = str(raw["Node Type"]) ?? "Unknown";
  const filters: string[] = [];
  for (const key of FILTER_KEYS) {
    const value = str(raw[key]);
    if (value) filters.push(`${key}: ${value}`);
  }
  const rawChildren = Array.isArray(raw.Plans) ? raw.Plans : [];
  const children: PlanNode[] = [];
  for (let i = 0; i < rawChildren.length; i++) {
    const child = readNode(rawChildren[i], `${id}.${i}`);
    if (child) children.push(child);
  }
  return {
    id,
    nodeType,
    relation: str(raw["Relation Name"]),
    alias: str(raw["Alias"]),
    indexName: str(raw["Index Name"]),
    joinType: str(raw["Join Type"]),
    startupCost: num(raw["Startup Cost"]),
    totalCost: num(raw["Total Cost"]),
    planRows: num(raw["Plan Rows"]),
    planWidth: num(raw["Plan Width"]),
    actualStartupTime: num(raw["Actual Startup Time"]),
    actualTotalTime: num(raw["Actual Total Time"]),
    actualRows: num(raw["Actual Rows"]),
    actualLoops: num(raw["Actual Loops"]),
    filters,
    buffers: readBuffers(raw),
    children,
  };
}

/** Normalise `ExplainResponse.plan` into a typed tree; returns empty roots for null/unknown shapes. */
export function parseExplainPlan(plan: unknown): ParsedPlan {
  if (!plan) return { roots: [], planningTimeMs: null, executionTimeMs: null };
  const items = Array.isArray(plan) ? plan : [plan];
  const roots: PlanNode[] = [];
  let planningTimeMs: number | null = null;
  let executionTimeMs: number | null = null;

  for (let i = 0; i < items.length; i++) {
    const entry = items[i];
    if (!isRecord(entry)) continue;
    if (planningTimeMs === null) planningTimeMs = num(entry["Planning Time"]);
    if (executionTimeMs === null) executionTimeMs = num(entry["Execution Time"]);
    const target = isRecord(entry.Plan) ? entry.Plan : entry;
    const node = readNode(target, `n${i}`);
    if (node) roots.push(node);
  }

  return { roots, planningTimeMs, executionTimeMs };
}
