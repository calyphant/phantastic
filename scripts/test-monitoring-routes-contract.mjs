import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/monitoring.md", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

// ─── Verify all routes documented ─────────────────────────────────────────

const routes = [
  "GET /{connection_id}/overview",
  "GET /{connection_id}/tables",
  "GET /{connection_id}/indexes",
  "GET /{connection_id}/queries",
  "GET /{connection_id}/locks",
  "GET /{connection_id}/connections",
  "GET /{connection_id}/cache",
  "GET /{connection_id}/bloat",
  "GET /{connection_id}/replication",
  "GET /{connection_id}/xid",
  "GET /{connection_id}/vacuum",
  "GET /{connection_id}/transactions",
  "GET /{connection_id}/seq-scans",
  "GET /{connection_id}/checkpoints",
  "GET /{connection_id}/temp-files",
  "GET /{connection_id}/health-report",
  "GET /{connection_id}/history",
  "POST /{connection_id}/recommendations",
  "POST /{connection_id}/recommendations/apply",
];

for (const route of routes) {
  assert.match(doc, new RegExp(`^## ${escapeRegExp(route)}`, "m"));
}
console.log(`✓ ${routes.length} routes documented`);

// ─── Overview ─────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/overview/);
assert.match(types, /export interface MonitoringOverview/);
assert.match(types, /total_size: string/);
assert.match(types, /total_bytes: number/);
assert.match(types, /active_connections: number/);
assert.match(types, /max_connections: number/);
console.log("✓ overview route and types verified");

// ─── Tables ───────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/tables/);
assert.match(types, /export interface MonitoringTableMetric/);
assert.match(types, /table_name: string/);
assert.match(types, /total_bytes: number/);
assert.match(types, /export interface MonitoringRestrictedEnvelope/);
assert.match(types, /data: T \| null/);
console.log("✓ tables route and types verified");

// ─── Indexes ─────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/indexes/);
assert.match(types, /export interface MonitoringIndexMetric/);
assert.match(types, /index_name: string/);
assert.match(types, /scans: number/);
assert.match(types, /is_unused: boolean/);
assert.match(types, /is_primary: boolean/);
console.log("✓ indexes route and types verified");

// ─── Queries ─────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/queries/);
assert.match(types, /export interface MonitoringQueryMetric/);
assert.match(types, /avg_ms: number/);
assert.match(types, /cache_hit_pct: number/);
assert.match(types, /export interface MonitoringQueriesParams/);
assert.match(types, /min_ms\?: number/);
console.log("✓ queries route and types verified");

// ─── Locks ───────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/locks/);
assert.match(types, /export interface MonitoringLockMetric/);
assert.match(types, /granted: boolean/);
assert.match(types, /duration: string/);
console.log("✓ locks route and types verified");

// ─── Connections ─────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/connections/);
assert.match(types, /export interface MonitoringConnectionsMetric/);
assert.match(types, /active: number/);
assert.match(types, /idle: number/);
assert.match(types, /idle_in_transaction: number/);
assert.match(types, /waiting_on_lock: number/);
console.log("✓ connections route and types verified");

// ─── Cache ────────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/cache/);
assert.match(types, /export interface MonitoringCacheMetric/);
assert.match(types, /table_cache_hit_ratio: number/);
assert.match(types, /index_cache_hit_ratio: number/);
console.log("✓ cache route and types verified");

// ─── Bloat ───────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/bloat/);
assert.match(types, /export interface MonitoringBloatMetric/);
assert.match(types, /bloat_ratio_pct: number/);
console.log("✓ bloat route and types verified");

// ─── Replication ─────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/replication/);
assert.match(types, /export interface MonitoringReplicationMetric/);
assert.match(types, /replay_lag_seconds: number/);
console.log("✓ replication route and types verified");

// ─── Xid ─────────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/xid/);
assert.match(types, /export interface MonitoringXidMetric/);
assert.match(types, /xid_percent_used: number/);
console.log("✓ xid route and types verified");

// ─── Vacuum ───────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/vacuum/);
assert.match(types, /export interface MonitoringVacuumMetric/);
assert.match(types, /dead_ratio_pct: number/);
assert.match(types, /last_autovacuum: string \| null/);
console.log("✓ vacuum route and types verified");

// ─── Transactions ─────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/transactions/);
assert.match(types, /export interface MonitoringTransactionMetric/);
assert.match(types, /txn_duration_seconds: number/);
console.log("✓ transactions route and types verified");

// ─── Seq Scans ────────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/seq-scans/);
assert.match(types, /export interface MonitoringSeqScanMetric/);
assert.match(types, /seq_scan_ratio_pct: number/);
console.log("✓ seq-scans route and types verified");

// ─── Checkpoints ─────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/checkpoints/);
assert.match(types, /export interface MonitoringCheckpointsMetric/);
assert.match(types, /checkpoints_timed: number/);
console.log("✓ checkpoints route and types verified");

// ─── Temp Files ───────────────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/temp-files/);
assert.match(types, /export interface MonitoringTempFilesMetric/);
assert.match(types, /temp_files: number/);
console.log("✓ temp-files route and types verified");

// ─── Health Report [Business+] ────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/health-report.*Business/);
assert.match(doc, /primary dashboard endpoint/);
assert.match(types, /export interface MonitoringHealthReport/);
assert.match(types, /overall_status: MonitoringHealthStatus/);
assert.match(types, /gauges: MonitoringHealthGauge\[\]/);
assert.match(types, /findings: MonitoringHealthFinding\[\]/);
assert.match(types, /category_scores: MonitoringCategoryScore\[\]/);
assert.match(types, /status_counts: MonitoringStatusCounts/);
assert.match(types, /export interface MonitoringHealthGauge/);
assert.match(types, /threshold_warning: number \| null/);
assert.match(types, /export interface MonitoringHealthFinding/);
assert.match(types, /sql_hint\?: string \| null/);
assert.match(types, /export interface MonitoringCategoryScore/);
assert.match(types, /"Storage" \| "Performance" \| "Connections" \| "Maintenance" \| "Replication"/);
console.log("✓ health-report [Business+] route and types verified");

// ─── History [Business+] ──────────────────────────────────────────────────

assert.match(doc, /## GET \/\{connection_id\}\/history.*Business/);
assert.match(doc, /trend.*t.*score.*status/);
assert.match(types, /export interface MonitoringHistory/);
assert.match(types, /snapshots: MonitoringSnapshot\[\]/);
assert.match(types, /trend: MonitoringTrendPoint\[\]/);
assert.match(types, /count: number/);
assert.match(types, /truncated: boolean/);
assert.match(types, /export interface MonitoringSnapshot/);
assert.match(types, /collected_at: string/);
assert.match(types, /export interface MonitoringTrendPoint/);
assert.match(types, /t: string/);
console.log("✓ history [Business+] route and types verified");

// ─── Recommendations [Business+] ─────────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/recommendations.*Business/);
assert.match(types, /export interface MonitoringRecommendationsResponse/);
assert.match(types, /recommendation_count: number/);
assert.match(types, /recommendations: MonitoringRecommendation\[\]/);
assert.match(types, /export interface MonitoringRecommendation/);
assert.match(types, /title: string/);
assert.match(types, /impact: MonitoringRecommendationImpact/);
assert.match(types, /affected_queries: string\[\]/);
assert.match(types, /export type MonitoringRecommendationImpact/);
assert.match(types, /"high" \| "medium" \| "low"/);
console.log("✓ recommendations [Business+] route and types verified");

// ─── Apply Recommendation [Business+] ────────────────────────────────────

assert.match(doc, /## POST \/\{connection_id\}\/recommendations\/apply.*Business/);
assert.match(doc, /sql.*string.*Yes/);
assert.match(doc, /apply_immediately/);
assert.match(doc, /"syntax_valid": false/);
assert.match(types, /export interface MonitoringApplyRecommendationRequest/);
assert.match(types, /sql: string/);
assert.match(types, /label: string/);
assert.match(types, /apply_immediately\?: boolean/);
assert.match(types, /export type MonitoringApplyRecommendationResponse/);
assert.match(types, /MonitoringApplyRecommendationSuccess/);
assert.match(types, /MonitoringApplyRecommendationSyntaxFailure/);
assert.match(types, /export interface MonitoringApplyRecommendationSuccess/);
assert.match(types, /syntax_valid: true/);
assert.match(types, /applied: boolean/);
assert.match(types, /apply_error: string \| null/);
assert.match(types, /export interface MonitoringApplyRecommendationSyntaxFailure/);
assert.match(types, /syntax_valid: false/);
assert.match(types, /error: string/);
console.log("✓ recommendations/apply [Business+] route and types verified");

// ─── Error Codes ─────────────────────────────────────────────────────────

assert.match(doc, /### Error Codes/);
assert.match(doc, /HTTP_ERROR.*403/);
assert.match(doc, /INSUFFICIENT_PRIVILEGES.*403/);
assert.match(doc, /APPLY_LOCK_CONTENTION.*409/);
assert.match(doc, /RATE_LIMITED.*429/);
assert.match(doc, /VALIDATION_ERROR.*422/);
assert.match(types, /export type MonitoringErrorCode/);
assert.match(types, /"HTTP_ERROR"/);
assert.match(types, /"INSUFFICIENT_PRIVILEGES"/);
assert.match(types, /"APPLY_LOCK_CONTENTION"/);
assert.match(types, /"RATE_LIMITED"/);
assert.match(types, /"VALIDATION_ERROR"/);
console.log("✓ Error codes verified");

// ─── Privilege Handling ──────────────────────────────────────────────────

assert.match(doc, /### Privilege Handling/);
assert.match(doc, /pg_monitor/);
assert.match(doc, /restricted envelope/);
assert.match(doc, /"data": null/);
assert.match(doc, /"restricted": true/);
assert.match(types, /export interface MonitoringRestrictedEnvelope<T>/);
assert.match(types, /data: T \| null/);
assert.match(types, /restricted: boolean/);
console.log("✓ Privilege handling verified");

// ─── Enums ───────────────────────────────────────────────────────────────

assert.match(types, /export type MonitoringHealthStatus/);
assert.match(types, /"healthy" \| "warning" \| "critical" \| "unknown"/);
assert.match(types, /export type MonitoringGaugeUnit/);
assert.match(types, /"percent" \| "bytes" \| "seconds"/);
console.log("✓ Enums verified");

// ─── Rate Limits ──────────────────────────────────────────────────────────

assert.match(doc, /Rate Limits/);
assert.match(doc, /30\/minute/);
assert.match(doc, /20\/minute/);
assert.match(doc, /10\/minute/);
assert.match(doc, /AI recommendations.*3\/minute/);
assert.match(doc, /no rate limit.*apply/);
console.log("✓ Rate limits documented");

console.log("\n✅ All monitoring route contract tests passed!");
console.log(`   Verified: ${routes.length} routes with full type coverage`);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}