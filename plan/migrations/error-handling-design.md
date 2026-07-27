# Error-Handling Design System

"When an error occurs, how do they handle it?" — this file turns the doc's error surface into a **UI
treatment system**. The migrations domain has ~40 documented error codes across 64 routes; without a
system they become 40 ad-hoc toasts. The rule: **the treatment is a function of the error's *class*, not
its code.** Classify once (`shared.ts:classifyFailure` already does), then route to a treatment.

## The treatment ladder (least → most intrusive)

| Treatment | When | Component | Example |
| --- | --- | --- | --- |
| **Inline field** | Input-local validation | `form-field-errors` under the field | `validate → syntax_valid:false` |
| **Inline banner** | Page-scoped, non-blocking, informational | `card`/notice strip | `projection_complete:false`, `redacted_fields` |
| **Guided handshake** | Recoverable block with a next step | `Modal` + action | `CONFIRMATION_REQUIRED`, `BACKUP_REQUIRED`, `OUTSIDE_APPLY_WINDOW` |
| **Toast** | Transient outcome, nothing to decide | `Toaster` | success, `APPLY_LOCK_CONTENTION` (retry later) |
| **Specialized modal** | Cross-domain, has its own UX | `AiQuotaModal`, operator-recovery modal | `429` AI quota, `BASELINE_ROLLBACK_FORBIDDEN` |
| **Conflict/refetch flow** | Concurrency — the world moved | inline diff + refetch | `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH`, `PROMOTION_DRIFT_STALE` |

**Never** use a red toast for something the user can act on — that's a handshake or modal. **Never** use a
modal for something ambient — that's a banner.

## Error classes → treatment

### Class A — Validation (input is wrong) → **inline**
`syntax_validation_failed` (create/validate), `UNSUPPORTED_GENERATED_BY`, `MIGRATION_SAFETY_CHECKS_REQUIRED`,
`INVALID_MIGRATION_SERIES_REQUIRED`, 422 body errors, `GOVERNANCE_POLICY_MALFORMED`.
→ Under the field or form. `validate` failure is *the* inline case: message beside the `SqlEditor`, Create disabled.
Programmer-only codes (`UNSUPPORTED_GENERATED_BY`) should never reach a normal user — if seen, it's a bug; log + generic inline.

### Class B — Recoverable governance block (there's a next step) → **guided handshake `Modal`**
`CONFIRMATION_REQUIRED` / `confirm_token`, `BACKUP_REQUIRED`, `OUTSIDE_APPLY_WINDOW` (+ force offer if allowed),
`BATCH_GOVERNANCE_INPUT_REQUIRED`, **approval-required** (the missing arm).
→ `shared.ts:classifyApplyFailure` already maps these to `{kind: confirm|backup|force_offer|blocked}`. Keep it; **add the approval arm** and make `backup` a picker (not text). Each modal states the reason + the single next action + `detail.next_actions`.

### Class C — Concurrency (the world moved under you) → **refetch + reconcile, not a dead toast**
`OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` (policy PUT), `PROMOTION_DRIFT_STALE`, `STALE_IDEMPOTENCY_KEY`,
`CONCURRENT_STATE_TRANSITION_CONFLICT`, `APPLY_LOCK_CONTENTION`, `SERIES_OPERATION_LOCK_CONTENTION`.
→ These mean **re-read**. Policy mismatch: refetch, show a diff, let the user re-apply. Drift stale: auto-offer "re-run drift-check" + `getPromotionRun`. Lock contention: toast "another operation is running" + (ideally) subscribe to the WS bus so the UI updates when it clears — not blind retry.

### Class D — Hard block / terminal (no client recovery) → **explain, don't alarm**
`BASELINE_ROLLBACK_FORBIDDEN` (→ operator recovery modal), `PROJECTED_CHAIN_VALIDATION_FAILED`,
`PROMOTION_BUNDLE_INVALID`, `notification_dispatch_permanently_failed`, `SERIES_LIMIT_REACHED` (→ archive/merge guidance).
→ A `Modal` or banner that *explains* and points elsewhere (operator flow, archive a branch). Calm, not red-alert.

### Class E — Cross-domain / dependency → **the other domain's UX**
`INSUFFICIENT_PRIVILEGES` (connection DB role) → "read-only role" + link to connection settings.
AI `429/503/413/502` → **`AiQuotaModal`** (429) / inline "AI unavailable" (503) / "too large" (413) / "provider error" (502) — **not** one generic toast (current defect at `m/[id]:271`).
`backup_required` → backups picker. These errors are *owned* by another domain; borrow its component.

### Class F — Authorization → **shape the UI, don't just catch 403**
`INSUFFICIENT_ROLE` (viewer/editor/admin/owner per route), share-link guest blocks.
→ Prefer **gating controls by known role** (hide/disable Apply for viewers, force-apply for non-`force_apply_allowed_roles`) so 403 is the *backstop*, not the primary UX. When it does fire: "You need admin to roll back," not "Request failed."

### Class G — Not-found → **reconcile local state**
`CONNECTION_NOT_FOUND`, `MIGRATION_NOT_FOUND`, `*_NOT_FOUND` (window/audit/event/environment/bundle/approval-request).
→ Usually means someone else deleted it. Remove from local list + gentle toast; for connection-not-found, bounce to the connection list.

### Class H — Transport → **`NetworkGuard` / retry**
Network failure (the `catch { toast.error("Network error") }` blocks). → `NetworkGuard` exists; prefer it for
whole-page load failures; keep the toast for per-action blips.

## Route-by-route quick reference (the codes that need a *specific* treatment)

| Route | Code | Class | Treatment |
| --- | --- | --- | --- |
| create | `syntax_validation_failed` | A | inline by editor |
| apply | `CONFIRMATION_REQUIRED` | B | confirm modal (token) |
| apply | `BACKUP_REQUIRED` | B | **backup picker** modal |
| apply | `OUTSIDE_APPLY_WINDOW` | B | force-offer or blocked modal |
| apply | (approval not approved) | B | **request/await approval** (missing) |
| apply/apply-all | `APPLY_LOCK_CONTENTION` | C | toast + WS-await |
| apply-all | `PROJECTED_CHAIN_VALIDATION_FAILED` | D | explain modal |
| rollback | `BASELINE_ROLLBACK_FORBIDDEN` | D | operator-recovery modal |
| resolve/split | governance block | B/D | block modal + `next_actions` |
| explain-conflicts | `429` | E | **`AiQuotaModal`** |
| explain-conflicts | `503/413/502` | E | distinct inline messages |
| governance PUT | `OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH` | C | refetch + diff + re-apply |
| series create | `SERIES_LIMIT_REACHED` | D | archive/merge guidance |
| promotion apply | `PROMOTION_DRIFT_STALE` | C | re-run drift-check + refetch |
| create/apply | `INSUFFICIENT_PRIVILEGES` | E | read-only role notice |
| any mutation | `INSUFFICIENT_ROLE` | F | gate control first |
| any | `*_NOT_FOUND` | G | reconcile local state |

## What exists vs what's missing

- **Exists & good:** `shared.ts` (`classifyFailure`, `classifyApplyFailure`, `failureMessage`, `failureHint`, `extractConfirmToken`) — the apply handshake is a solid Class-B engine.
- **Missing:** the **approval arm** (Class B), the **AI code branching** (Class E — components already exist), **concurrency reconcile** for policy/drift (Class C), **role-gating** as the primary auth UX (Class F), and the **operator-recovery modal** for baselines (Class D).
- **Principle to enforce project-wide:** every `scopedToast(..., failureMessage(r))` that sits on a *recoverable* code is a bug — it's using a Toast (ladder rung 4) where a handshake/modal (rung 3/5) is required. Grep for these and reclassify.
