# Billing / workspace-slot purchasing — API alignment notes

Scope: workspace-slot purchasing end-to-end — `src/routes/(app)/workspaces/new/+page.svelte`,
`src/routes/(app)/settings/workspace-slots/+page.svelte`, `src/routes/(app)/w/[workspaceSlug]/settings/billing/+page.svelte`,
`src/routes/(app)/w/[workspaceSlug]/settings/billing/limits/+page.svelte`, and the shared
`src/lib/components/PaymentStatusModal.svelte`. Ground truth is `src/lib/api/platform/billing.ts`,
`src/lib/api/types.ts`, and `src/docs/api/billing.md`.

## Fixed: broken call sites (methods that never existed on `BillingApi`/`TeamsApi`)

| Page | Broken call | Real method / fix |
| --- | --- | --- |
| `settings/billing/+page.svelte` | `api.platform.billing.me()` | No such route exists. Replaced with `getWorkspaceSubscription(workspaceId)`, the documented route for "what plan is this workspace on". |
| `settings/billing/+page.svelte` | `api.platform.billing.plans()` | Real method is `listPlans()`. |
| `settings/billing/+page.svelte` | `api.platform.billing.invoices()` | Real method is `listWorkspaceInvoices(workspaceId, params)`. |
| `settings/billing/+page.svelte` | `api.platform.billing.checkout({ tier, ... })` | Real method is `createCheckout({ product_type: "subscription", product_code, currency, redirect_url, workspace_id, idempotency_key })` — no generic `.checkout()`, and the field is `product_code` (`"team" \| "business"` only), not `tier`. |
| `settings/billing/+page.svelte` | `api.platform.billing.classifyFailure(result)` | Real name is `classifyBillingFailure(result)`. |
| `settings/billing/+page.svelte` | Treated `builder`/`mega_team`/`team` as three purchasable tiers plus `explorer`/`enterprise` | Per `billing.md:75` (`POST /checkout`) only `team` and `business` are checkout-supported paid plans. Rewrote the tier list/order to `explorer → team → business → enterprise`. |
| `settings/billing/limits/+page.svelte` | `api.platform.billing.limits()` | No such route exists anywhere in the documented API. Rewrote to derive limits/features from `listPlans()` filtered to the workspace's current `plan_code` (from `getWorkspaceSubscription`). |
| `settings/billing/limits/+page.svelte` | `api.iam.teams.listMembers(workspaceId)` | Real method is `listWorkspaceMembers(workspaceId)`. |
| `billing/success/+page.svelte` (deleted) | `api.platform.billing.me()` | Page deleted outright — see "Archived `src/routes/billing/*`" below. |

## Archived `src/routes/billing/*`

Per explicit direction, `src/routes/billing/success`, `src/routes/billing/cancel`, and
`src/routes/billing/+page.server.ts` were deleted. All three were non-functional (calling
`.me()`, which doesn't exist) or dead redirects. Payment confirmation is now a modal
(`PaymentStatusModal.svelte`, mounted globally in `src/routes/(app)/+layout.svelte`) that
triggers off `tx_ref`/`transaction_id` query params on whatever page the user lands back on,
rather than a dedicated route. Every checkout call now sets `redirect_url: window.location.href`
(the page the user was already on) instead of a fixed `/billing/success` URL.

## Real capability gap: `product_type` is not recoverable from the Flutterwave redirect alone

`billing.md` documents `redirect_url` as a field the frontend supplies, and says the frontend
should "poll `GET /workspace-slots`" (or `/subscription`, or `/ai-credits`) after redirect —
but it does **not** document what query parameters Flutterwave actually appends to
`redirect_url` on return (no worked example of the callback URL, e.g. `?status=successful&tx_ref=...`
vs Flutterwave's more common `?status=...&tx_ref=...&transaction_id=...`). Since we can't
guess Flutterwave's exact wire format with confidence, and the checkout response's
`product_type` field has no guaranteed way back into the return URL, `PaymentStatusModal.svelte`
works around this by stashing `{ productType, txRef }` in `sessionStorage` at checkout-click
time (`stashPendingCheckout`/`consumePendingCheckout` in `src/lib/utils/idempotency.ts`) and
reading it back keyed by `tx_ref` when the modal detects a return. This is a client-only
workaround; if Flutterwave's actual redirect param names differ from `tx_ref`/`transaction_id`/`status`,
the modal simply won't trigger. **Needs confirmation from whoever configured the Flutterwave
dashboard integration**, ideally documented as a worked example in `billing.md`.

## Real capability gap: `GET /billing/me/{workspace_id}` is referenced but never documented

`billing.md:1839` and `:1899` both reference `GET /billing/me/{workspace_id}` ("For a simpler
'what tier is this workspace?' check, use `GET /billing/me/{workspace_id}`") but there is no
`## GET /billing/me/{workspace_id}` section anywhere in the doc, and `BillingApi` has no
corresponding method. We did not implement a call to it since its request/response shape is
undocumented. `getWorkspaceSubscription()` is used instead everywhere a "current plan" check
is needed; it is more expensive (returns full subscription state) than the flat-tier check the
docs imply exists, but it is the only documented option.

## Real capability gap: undocumented `limits`/`features` keys

The old `settings/billing/limits/+page.svelte` hardcoded five `limits` keys
(`connections`, `workspace_members`, `ai_requests_per_day`, `backups_per_month`,
`query_timeout_seconds`) and nine `features` keys (`ai_assist`, `backups`, `migrations`,
`team_collab`, `monitoring`, `advanced_diff`, `workspace_subdomain`, `audit_logs`,
`ai_assist_lite`). Every worked example response in `billing.md` (`GET /products`,
`GET /products/{type}/{code}`, `GET /plans`) only ever shows `limits: {connections,
workspace_members}` and `features: [basic_editor, ai_assist, team_collab]`. The rewritten
limits page now renders whatever `limits`/`features` the backend actually returns generically
(with icon/label metadata only for the three confirmed feature codes, falling back to a
generic icon/label for anything else) instead of assuming the larger hardcoded set exists.
If the backend does expose additional limit/feature keys, they'll render with a generic
fallback rather than being dropped — but the richer per-feature copy/icons in the old page
were unconfirmed and have been removed rather than left presenting fictional data as real.

## Implemented: workspace-slot purchase UI (previously zero UI existed)

`createWorkspaceSlotCheckout()` and `listWorkspaceSlotLedger()` existed correctly in
`src/lib/api/platform/billing.ts` but had zero callers anywhere in the app. Added:

- A "Buy a workspace slot" button in `workspaces/new/+page.svelte`'s out-of-slots state,
  calling `createWorkspaceSlotCheckout` with `redirect_url: window.location.href`.
- A new account-level settings page, `src/routes/(app)/settings/workspace-slots/+page.svelte`
  (linked from the sidebar as "Workspace Slots"), showing total/used/remaining slots, a
  "Buy a slot" action, and the full ledger from `listWorkspaceSlotLedger()`. Placed at the
  account level (not per-workspace) because slots are user-scoped per `billing.md:2420`
  ("The response is scoped to the authenticated user — no `workspace_id` parameter").
- `PaymentStatusModal.svelte`, mounted globally, which for workspace-slot purchases polls
  `GET /workspace-slots` for up to 30s after redirect (per `billing.md:2463`'s instruction),
  then offers a "Create workspace now" CTA straight into `/workspaces/new` once the slot is
  confirmed, or a "still processing" state if polling times out.
