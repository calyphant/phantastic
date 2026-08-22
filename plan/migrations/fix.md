# Migrations API — Fix Plan

Fixes for the gaps identified in the migrations API doc → implementation audit.
Source of truth: `src/docs/api/migrations.md`. Files touched are frontend-only —
`src/lib/api/types.ts`, `src/lib/api/engine/migrations.ts`, and their consumers
under `src/lib/stores/migrations/` and `src/lib/components/migrations/`.

Every fix is atomic: type/impl edit → consumer updates → tests → typecheck →
lint. Do them in order; each unblocks the next.

## Bug 1 — `ResolveMigrationRequest.split_groups` is the wrong shape

**Symptom.** Calling `api.migrations.resolve(cid, mid, { strategy: "split",
split_groups })` today serializes `split_groups` as `number[][]`. The backend
contract (`src/docs/api/migrations.md` § POST /{migration_id}/resolve, line 760)
requires `Array<{ label: string; statement_indexes: number[] }>` — same shape as
`MigrationSplitRequest.groups` in `types.ts:1461-1465`. Any caller that goes
through `resolve()` for split will get a 422 from the backend. Latent today only
because the conflict panel routes split through the dedicated `POST /split`
endpoint instead.

**Fix.**

1. `src/lib/api/types.ts:907-913` — change `ResolveMigrationRequest`:
   - Replace `split_groups?: number[][] | null;` with
     `split_groups?: Array<{ label: string; statement_indexes: number[] }> | null;`.
   - Optionally extract a shared `MigrationSplitGroup` interface at the top of
     the split section and reuse from both `MigrationSplitRequest.groups` and
     `ResolveMigrationRequest.split_groups` — avoids the two shapes drifting
     again.
2. Search consumers: `rg -n "split_groups" src` — anything constructing the
   field must switch to the object form.
3. Add a unit test in `src/lib/api/__tests__/` (or co-located): call the client
   with `strategy: "split"` and a fake `fetch` that captures the body; assert
   the JSON body's `split_groups[0]` has `label` and `statement_indexes`.
4. `pnpm check` and `pnpm lint`.

## Bug 2 — `SplitMigrationResponse` (resolve+split return type) is under-typed

**Symptom.** Two types describe the same `migration_split.v1` envelope:
- `types.ts:914-917` `SplitMigrationResponse` — only `contract, migrations`.
- `types.ts:1558-1564` `MigrationSplitDetail` — full envelope: `contract,
  original_migration_id, superseded_by_migration_ids, migrations,
  idempotent_replay`.

`ResolveMigrationResponse = MigrationResponse | SplitMigrationResponse`
(types.ts:918) uses the stripped one, so callers of `resolve()` with
`strategy: "split"` can't see `original_migration_id`,
`superseded_by_migration_ids`, or `idempotent_replay`.

**Fix.**

1. `src/lib/api/types.ts` — delete the `SplitMigrationResponse` interface
   (lines 914-917). Change line 918 to
   `export type ResolveMigrationResponse = MigrationResponse |
   MigrationSplitDetail;`.
2. Keep the alias `MigrationSplitResponse = MigrationSplitDetail` — it names
   the return type of `POST /split` and nothing else needs to change there.
3. `rg -n "SplitMigrationResponse" src` — update any import to
   `MigrationSplitDetail` (or the existing `MigrationSplitResponse` alias).
   Discriminate at call sites via the `contract` tag, same as before.
4. `pnpm check` — will surface any consumer that read the union without
   narrowing; narrow with `"contract" in result && result.contract ===
   "migration_split.v1"` and then access the additional fields.

## Bug 3 — `cancelPromotionRun` sends an empty JSON body

**Symptom.** `migrations.ts:245` calls `postObject(..., {}, token)`. The doc
(§ POST /promotion-runs/{id}/cancel, line 3742) says "No request body." The
current code serializes `{}` with `Content-Type: application/json`, which the
backend accepts but is contract noise.

**Fix.**

1. `src/lib/api/engine/migrations.ts:244-246` — switch to bodyless POST:
   ```ts
   cancelPromotionRun(promotionRunId: string, token?: string | null) {
     return this.getPostPath<MigrationPromotionRunResponse>(
       `promotion-runs/${promotionRunId}/cancel`,
       token,
     );
   }
   ```
2. Rename `getPostPath` to `postPath` while you're there — the current name
   reads like a GET helper and is used exactly here plus in `activateSeries`.
   (Optional; separate commit if you split.)
3. Update the co-located test if one exists; otherwise skip.

## Bug 4 — `suggestRenameResolution` sends an empty JSON body

**Symptom.** `migrations.ts:304` accepts `body:
MigrationSuggestRenameResolutionRequest = {}` and posts it. The doc (§ POST
/{migration_id}/suggest-rename-resolution, line 5260) says "No request body."
The type `MigrationSuggestRenameResolutionRequest = Record<string, never>` in
`types.ts:1466` says the same thing.

**Fix.**

1. `src/lib/api/engine/migrations.ts:304-306` — drop the `body` parameter and
   switch to `getPostPath` (or `postPath` after rename):
   ```ts
   suggestRenameResolution(
     connectionId: string,
     migrationId: string,
     token?: string | null,
   ) {
     return this.getPostPath<MigrationSuggestRenameResolutionResponse>(
       `${connectionId}/${migrationId}/suggest-rename-resolution`,
       token,
     );
   }
   ```
2. `src/lib/api/types.ts:1466` — delete the `MigrationSuggestRenameResolutionRequest`
   type (unused after this change). Remove its import from `migrations.ts:69`.
3. `rg -n "suggestRenameResolution|MigrationSuggestRenameResolutionRequest" src`
   — update any caller that was passing an empty object; drop the argument.
4. `pnpm check`.

## Cleanup 5 — conditional-required fields aren't validated client-side

**Symptom.** Several request types have conditionally-required fields the doc
enforces at 422 but our types leave optional. Each round-trip to the backend
for a request the client already knows is invalid is a wasted cycle and a
worse UX than a client-side error. In scope:

- `MigrationApprovalReviewRequest.comment` — required when `decision ===
  "rejected"`. (Doc line 1160.)
- `ApplyMigrationRequest.force_reason` (and same on
  `ApplyAllMigrationsRequest`) — required when `force_apply === true`. (Doc
  lines 618, 824.)
- `ResolveMigrationRequest.target_migration_id` — required for `rebase` and
  `squash` strategies. (Doc line 758.)
- `ResolveMigrationRequest.split_groups` — required for `split` strategy.
  (Doc line 760, and see Bug 1.)
- `MigrationRetentionRequest` — at least one of `retention_hold` /
  `retained_until` required. (Doc lines 2013-2014, 2181-2182.)
- `MigrationApplyWindowPatchRequest` — at least one field besides
  `idempotency_key` required. (Doc line 1786.)
- `MigrationGovernancePolicyRequest` — at least one policy field besides
  `idempotency_key` and `expected_version` required. (Doc line 2383.)
- `MigrationEnvironmentPatchRequest` — at least one field required. (Doc line
  3259.)
- `MigrationSeriesPatchRequest` — at least one of `name`, `description`,
  `retention_hold` required. (Doc line 4186.)

**Fix.** Add a single validator module rather than trying to encode the rules
in the type system (discriminated unions get unwieldy for the multi-field
"at least one of X" cases).

1. Create `src/lib/api/engine/migration-request-validators.ts` exporting one
   pure function per request type listed above. Each returns
   `{ ok: true } | { ok: false; error: { field: string; message: string } }`.
   Keep messages short; they surface as inline form errors.
2. Wire each validator into the corresponding store (search under
   `src/lib/stores/migrations/`) at the same point the store builds the
   request body. On `{ ok: false }`, short-circuit into the store's existing
   validation-error state — do not call the API.
3. Co-located `*.test.ts` per validator: happy path, each conditional branch,
   boundary (empty string vs undefined).
4. Do NOT change the request type signatures themselves — the backend contract
   still allows the "optional at the type level, conditional at runtime" shape
   and other API clients depend on that.

## Cleanup 6 — `classifyFailure` collapses domain 404s when the backend omits a code

**Symptom.** `migrations.ts:308-314`:

```ts
if (code && MIGRATION_ERROR_CODES.has(code)) return code;
if (failure.meta.status === 404)
  return code === "connection_not_found" ? "connection_not_found" : "not_found";
```

The doc-level error envelope always includes a `detail.code` on 404, so the
early return handles domain-specific 404s correctly. But if the backend ever
returns bare `{"detail": "..."}` on 404 (a documented fallback shape, doc
lines 78-84), everything but `connection_not_found` collapses to `not_found`
and the UI loses the ability to distinguish "migration not found" from
"apply window not found" etc.

**Fix.** Optional 2nd argument on `classifyFailure`, non-breaking.

1. Add `MigrationNotFoundDomain` type in `src/lib/api/types.ts` as a string
   union of `"migration" | "approval_request" | "apply_window" |
   "force_audit" | "migration_event" | "notification" |
   "promotion_environment" | "promotion_bundle"`. Comment it so future
   readers know the values map 1:1 to the `*_not_found`
   `MigrationFailureType` codes.
2. Change `classifyFailure(failure: ApiFailure)` to
   `classifyFailure(failure: ApiFailure, expectedNotFound?:
   MigrationNotFoundDomain)`. Inside the 404 branch: return
   `connection_not_found` first (unchanged); if a hint is passed, return
   `` `${expectedNotFound}_not_found` `` (cast to `MigrationFailureType`);
   else fall back to `"not_found"`. The explicit-code branch above already
   handles domain-specific codes when present, and continues to take
   precedence over the hint.
3. Update `scripts/test-migrations-domain-contract.mjs` — the current
   assertion pins the old ternary. Split it into three assertions: the
   `connection_not_found` branch, the hint branch, and the bare
   `not_found` fallback.
4. Add `src/lib/api/engine/migrations.test.ts` with cases: 422 →
   validation; 404 with explicit code (both `connection_not_found` and a
   domain-specific `*_NOT_FOUND` in `detail.code`) beats the hint; every
   `MigrationNotFoundDomain` value maps a bare 404 to its `*_not_found`;
   bare 404 with no hint → `not_found`; 500/200 → `unknown`. Mock
   `$env/dynamic/public` at the top of the file — `ApiClient` reads it and
   the SvelteKit env pipeline isn't loaded under vitest.
5. Existing callers (~90 across stores, pages, components) keep working
   unchanged — the hint is opt-in. Adopt it incrementally where the
   store/page knows exactly which route it just hit and would otherwise
   surface a generic "not found" for a bare 404.

## Cleanup 7 — `dispatchNotifications` must be workspace-admin-gated in the UI

**Symptom.** `MigrationsApi.dispatchNotifications` is exposed on the browser
client (`migrations.ts:205-207`). The doc (§ POST
/{connection_id}/notifications/dispatch, lines 2583-2584) gates the route on
**workspace admin role or above, share-link guests rejected with 403** —
same rung as apply, apply-all, rollback, series activate/archive/restore,
apply-windows, force-audits, notifications, diagnostics, environments, and
promotion runs (Authorization Matrix, doc line 31). This is a **workspace
membership role**, not a platform-admin flag. The code comment at
`migrations.ts:194-200` already notes "no user has asked for one" — so the
call exists without a UI, and any future caller could invoke it from any
context.

**Fix.**

1. Confirm the sole consumer is the notifications outbox page at
   `src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/notifications/+page.svelte`
   (todo #42). Run `rg -n "dispatchNotifications" src` — anything outside
   that page is unexpected and needs to move behind the same gate or be
   removed.
2. In the notifications page and any store it uses (search under
   `src/lib/stores/migrations/`), read the current workspace membership from
   the workspace members / current-user store and gate the "Dispatch" button
   on:
   - workspace role ∈ {`admin`, `owner`} (or whatever set the shared
     role-gate helper treats as "admin or above" — reuse it, don't re-derive
     the ordering here), AND
   - session is not a share-link guest (share-link guests fail the admin
     rung on every governance route per the matrix; the same helper other
     admin-tier pages use should apply).
3. Hide the button entirely when either gate fails — don't render disabled.
   A tooltip on hover of the nearby row explaining "requires workspace
   admin" is enough for discoverability if a viewer stumbles onto the page.
4. Do NOT lock the API method itself (no runtime role check inside
   `MigrationsApi`). The backend is the source of truth for authorization;
   the client just avoids surfacing an action that will 403.
5. Add a small svelte test on the page store: with a viewer/editor role,
   the dispatch action is absent; with admin/owner, it is present; with
   share-link guest, it is absent.

## Verification

Run these after every fix, from repo root:

```
pnpm check
pnpm lint
pnpm test --run src/lib/api
pnpm test:migrations-surface   # exists per todo.md #5
```

Do NOT push a fix unless the four above are clean. `pnpm check` catches the
consumer fallout for Bugs 1, 2, and 4. Bug 3 is behavior-only, so lean on the
existing client test to catch a signature regression. For Cleanup 7, add the
notifications page tests to the same run.

## Terminology note

Throughout this plan, "admin" means **workspace admin** — the workspace
membership role — not a platform-admin flag. Every route in this doc's
Authorization Matrix (line 31) is workspace-role-scoped. Do NOT wire fixes
against a global admin flag; use the existing workspace-membership store /
role-gate helper the rest of `src/routes/(app)/w/[workspaceSlug]/` uses.

## Out of scope

- Notifications worker routes (`claim`, `sent`, `failed`) stay excluded per the
  comment at `migrations.ts:194-200`.
- Type signatures for successful responses (`MigrationResponse`,
  `MigrationSeriesResponse`, etc.) — no observed drift from the doc; leave
  alone.
