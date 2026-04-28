# Frontend API Coverage Evaluation vs `src/calyphant-api-reference.md`

## Executive summary

Your frontend API contractor has **broad endpoint coverage** across auth, IAM, engine, platform, and AI modules, but there are several critical contract mismatches that can silently drop backend functionality or cause incorrect payloads.

**Verdict:**
- ✅ Most endpoint families exist.
- ⚠️ Multiple request/response schema drifts exist (especially `schema.ts` + `tables.ts`).
- ⚠️ Real-time flow support exists (SSE + WS), but lifecycle semantics are incomplete for production-grade reliability.
- ❌ The current client does not yet fully capture all backend information flow “including whispers” (headers, 200-with-error payloads, two-phase confirmations, stream protocol edge cases).

---

## What is already covered well

- Core HTTP client with auth token injection and response metadata (`X-Request-ID`, `X-Process-Time`).
- API modules map closely to backend domains:
  - IAM: auth/users/teams
  - Engine: connections/schema/migrations/query/tables/extensions/backups
  - Platform: system/monitoring/billing/notifications/admin
  - AI: status/quota/sql/explain/optimize
- SSE and WebSocket utilities exist (`readSseStream`, `WorkspacePubSub`).

---

## Gap analysis

## 1) Contract drift (high risk)

These are the biggest accuracy gaps between backend doc and frontend methods/types.

### 1.1 Schema API payload field drift

- `createTable` uses `is_primary_key`; backend docs specify `primary_key`.
- `alterColumn` uses `rename_to`, `data_type`, `nullable`; backend docs specify `new_name`, `new_type`, `set_nullable`, etc.
- `createIndex` sends flattened fields (`index_name`, `where`, etc.); backend docs require nested `index: {...}` object.
- FK/check/unique/drop-constraint methods use names like `table_name`/`expression`, but docs use `table` + structured `constraint` for check constraints.
- `createEnum` uses `enum_name`; backend docs specify `name`.

**Impact:** DDL actions may fail validation (422) or behave unexpectedly.

### 1.2 Table query contract drift

- `TableQueryRequest` uses:
  - `op` (docs: `operator`)
  - `order_by` (docs: `sort`)
  - `select` (docs: `columns`)
- Operators differ (`ne`, `not_in`, `contains`) vs documented set (`neq`, `like`, `is_not_null`, etc.).

**Impact:** Row query filters/sorting can be ignored or rejected.

### 1.3 Destructive two-phase confirmation not fully modeled

Backend requires `confirmed` + `confirm_token` on destructive endpoints (schema/table/index/constraint/enum and row delete workflows). Several frontend method signatures do not expose all documented phase-2 fields consistently.

**Impact:** UI cannot safely complete confirmation flows for all destructive operations.

---

## 2) Information-flow blind spots ("whispers")

### 2.1 200-with-error patterns are not normalized

Backend uses HTTP 200 with `error` fields in places like query execution/streams/connection tests. Client returns raw success payload and leaves detection to each caller.

**Impact:** silent failures unless every call site re-checks `data.error`.

### 2.2 SSE parser is minimal and may miss edge protocol details

Current parser:
- reads only first `data:` line per event block,
- ignores multi-line `data:` concatenation behavior,
- does not parse `event:`/`id:` fields,
- relies on simple `\n\n` framing only.

**Impact:** partial/malformed event handling risk under proxies/chunking variation.

### 2.3 WebSocket lifecycle policy is under-modeled

Doc-specific semantics are not enforced in helper:
- `1008` backoff guidance,
- `4003` never reconnect,
- `workspace_deleted` handling strategy,
- ingress frame-rate discipline hints,
- richer event typing for schema/migration/presence/share-link events.

**Impact:** reconnect storms, stale UI state, or event handling inconsistencies.

### 2.4 Response headers and rate-limit hints not elevated

While raw headers are available, there is no helper-level normalization for:
- quota/rate-limit behavior,
- `Content-Disposition` export metadata beyond `downloadBlob`,
- consistent retry/backoff guidance plumbing.

**Impact:** weaker UX during throttling and exports.

---

## 3) Type-system gaps

- Many backend unions are collapsed to loose `string` / `Record<string, unknown>`.
- WS `SignalEvent` is currently broad; lacks discriminated union by `event`.
- SSE event models for query/table/AI flows are merged into one loose interface.

**Impact:** fewer compile-time guarantees and higher runtime branching bugs.

---

## Implementation plan (to close all gaps)

## Phase 1 — Lock the contract (foundation)

1. **Generate an endpoint contract inventory**
   - Build a machine-readable map from `calyphant-api-reference.md`.
   - Build a second map from `src/lib/api/**/*.ts` methods.
   - Diff for: missing endpoints, method/path mismatches, field mismatches.

2. **Define canonical DTOs**
   - Introduce request/response interfaces per endpoint group.
   - Model two-phase destructive flows explicitly with discriminated unions.

3. **Add contract tests**
   - Unit tests that assert each API method emits correct path/method/query/body keys.
   - Snapshot tests for payload keys on critical schema/tables endpoints.

## Phase 2 — Fix correctness gaps (priority)

1. **Normalize `schema.ts` payloads to backend doc names**
   - Rename drifted fields and support all documented options.
   - Ensure confirm-token flows are represented for destructive operations.

2. **Normalize `tables.ts` query payloads**
   - Align `filters.operator`, `sort`, and `columns` naming.
   - Support full documented operator set.

3. **Add safe wrappers for 200-with-error endpoints**
   - Optional helpers like `executeStrict`, `testConnectionStrict` that map data-level errors into `ApiFailure`.

## Phase 3 — Real-time reliability ("whispers")

1. **Upgrade SSE reader**
   - Full SSE framing support (`data` multiline join, optional `event`/`id`, heartbeat/comment handling).
   - Provide typed stream readers per channel: query/table/ai.

2. **Upgrade WS client**
   - Built-in reconnect policy honoring close-code semantics from the doc.
   - Do-not-reconnect for `4003`; bounded backoff for `1008`/network closures.
   - Strongly typed event union for schema/migration/team/presence/share-link/ui_toast.

3. **Debounce and fan-out helpers**
   - Add `schema_changed` debounce utility (250ms default).
   - Add optional event bus to keep all views in sync.

## Phase 4 — Observability and developer ergonomics

1. **Expose request tracing hooks**
   - Middleware-style hooks with `request_id`, endpoint, latency, status, and logical error flags.

2. **Improve export/download ergonomics**
   - Utility to parse filename + export stats headers for schema/table exports.

3. **Add docs for frontend consumers**
   - "How to handle two-phase destructive endpoints"
   - "How to handle 200-with-error"
   - "How to consume SSE/WS safely"

## Phase 5 — Continuous compliance

1. **CI contract guardrail**
   - Failing check when frontend method signatures drift from backend contract map.

2. **Versioned changelog sync**
   - For every backend API change, require frontend contract update + test snapshot update.

---

## Priority order (what to do first)

1. `schema.ts` and `tables.ts` request-shape corrections.
2. Two-phase confirmation support normalization.
3. SSE/WS robustness enhancements.
4. Typed unions and strict wrappers for 200-with-error endpoints.
5. CI contract-drift automation.

---

## Definition of done for “capture all information flow… even whispers”

You can consider this complete when:

- Every documented endpoint has a corresponding method or explicit non-frontend exclusion.
- All request/response field names match backend docs exactly.
- Destructive endpoints support both phase 1 and phase 2 in typed APIs.
- Stream clients capture all event variants and close-code semantics.
- Data-level errors inside HTTP 200 are surfaced consistently.
- CI blocks contract drift automatically.
