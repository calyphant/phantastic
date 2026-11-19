# Billing

Plans, checkout, subscriptions, AI credits, workspace slots, invoices, payments and billing profiles. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/billing.md`, the notification event matrix in `notifications.md`, and the decision that card details follow the API as documented, with strict input checks in the console.

## Two kinds of billing

| Belongs to  | What                                                                                      | Where                                                  |
| ----------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| A workspace | Subscription plan, AI credits, workspace invoices and payments, workspace billing profile | `/w/[workspaceId]/settings/billing/*`, owner and admin |
| The person  | Workspace slots, personal invoices, personal billing profile, saved payment methods       | `/account/billing/*`                                   |

Any member can read a workspace's tier and limits (`GET /billing/me/{id}`, `GET /billing/limits/{id}`); everything else in workspace billing is owner and admin, and the API answers 404 rather than 403 to others.

## Pages

| Page                                         | What it is                                                                                                                                                                                                                                                                                                   | Main routes                                                                                                                        |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `/w/[ws]/settings/billing`                   | Overview: current plan and status (active, past due, grace period, cancelled, expired, or free `explorer`), period end, scheduled change (`pending_plan_code`), usage against limits, AI credit balance. Actions: change plan, cancel, resume. Tabs: Invoices, Payments, Purchase attempts, Billing profile. | `GET /billing/me/{id}`, `GET .../subscription`, `GET /billing/limits/{id}`, invoices, payments, purchase intents, billing account  |
| `/w/[ws]/settings/billing/plans`             | Plan comparison from the public catalogue: price, limits, features, and which plans can be bought directly. `enterprise` and sales-only products show "Contact sales".                                                                                                                                       | `GET /billing/plans`, `GET /billing/products`                                                                                      |
| `/w/[ws]/settings/billing/checkout?product=` | Card checkout for a plan or an AI credit bundle (below).                                                                                                                                                                                                                                                     | `POST /billing/checkout`, `POST .../ai-credits/refills/checkout`, `POST /billing/checkout/{id}/authorize`                          |
| `/w/[ws]/settings/billing/checkout/return`   | Where the card provider sends the user back after 3D Secure. Shows the outcome (below).                                                                                                                                                                                                                      | `GET /billing/purchase-intents/{id}`                                                                                               |
| `/w/[ws]/settings/billing/ai-credits`        | Balance by grant type, grant history and usage history, both with "Load more" (cursor `created_at:id`). "Buy credits" opens checkout.                                                                                                                                                                        | `.../ai-credits`, `.../grants`, `.../usage`                                                                                        |
| `/account/billing`                           | Workspace slots (allocation, usage, ledger of the last 100 entries), personal invoices, personal billing profile, saved payment methods.                                                                                                                                                                     | `GET /billing/workspace-slots`, `.../ledger`, `GET /billing/invoices`, `GET`/`PATCH /billing/billing-account`, payment instruments |
| `/account/billing/checkout`                  | Card checkout for one extra workspace slot.                                                                                                                                                                                                                                                                  | `POST /billing/workspace-slots/checkout`                                                                                           |

## Checkout

One flow for subscriptions, AI credit bundles and workspace slots.

1. **Card form.** Card number (12 to 19 digits, checked with the Luhn sum), expiry month and year (not in the past), CVV (3 or 4 digits), and currency (`USD` or `NGN`). The card details live only in the form's local state: never in the URL, never in query caches or stores, never logged, and cleared as soon as the request settles. The Sentry scrubber already drops request bodies.
2. **Request** with an idempotency key made once when the form opens (kept across retries of the same attempt) and `redirect_url` set to the return page on this origin.
3. **Answer**, branched in this order, as the doc requires:

| Answer                                           | What the console does                                                                                                 |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `pending_authorization` is `pin`, `otp` or `avs` | Ask for the card PIN, the one-time code, or the billing address; send `POST /checkout/{checkout_intent_id}/authorize` |
| `payment_link` is set                            | Send the browser to it for 3D Secure; the provider returns to the return page                                         |
| `status: succeeded`                              | Success screen; refetch billing state                                                                                 |
| `status: pending`                                | The return page's waiting state                                                                                       |
| `status: failed` or `voided`                     | Show the reason; the user may try again with a new attempt                                                            |

4. **Return page.** Reads the purchase intent. Settlement arrives by webhook, so the page waits with a bounded check of the intent (every few seconds, stopping after about two minutes), then says "We'll notify you when the payment completes". The `billing_payment_succeeded` and `billing_payment_failed` notifications and toasts confirm it later.
5. **Errors** carry `code`, `field` and `meta`:

| Code                                                                                                      | What the console does                                                 |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `payment_provider_timeout`, `payment_provider_unavailable` (`meta.can_retry: true`)                       | "Try again" with the same idempotency key                             |
| `payment_provider_rejected` (`can_retry: false`)                                                          | Show the reason; a new attempt needs new card details and a new key   |
| `checkout_in_progress`                                                                                    | "A payment is already in progress"; link to the purchase attempts tab |
| `checkout_authorization_mismatch`                                                                         | Switch the prompt to `meta.pending_authorization`                     |
| `idempotency_conflict`, `intent_not_reusable`, `checkout_intent_not_reusable`, `checkout_intent_consumed` | Start a new attempt with a new key                                    |
| `product_unavailable`, `sales_contact_required`, `checkout_plan_unsupported`                              | Hide checkout for that product; show "Contact sales" where it applies |
| Field codes (`redirect_url_required`, `workspace_required` and the like)                                  | Programming errors; report and show a generic message                 |

## Subscription changes

- **From the free plan** (`explorer`), a paid plan is bought through checkout.
- **Upgrade** (`POST .../subscription/upgrade`) records `pending_plan_code`; the tier changes after the next successful payment, around `current_period_end`. The page says so plainly (open question 1).
- **Downgrade** is scheduled for the end of the period. Before confirming, the dialog compares current usage with the lower plan's limits from the catalogue and lists what would be over the limit.
- `upgrade_in_progress` and `downgrade_in_progress` (409) mean another change is already scheduled; the page shows it instead.
- **Cancel** offers end of period (default) or immediately; immediately needs a typed confirmation.
- **Resume** appears only in `past_due` or `grace_period`.
- A plan change revokes workspace tokens (`Workspace token has been revoked.`); the session layer refreshes them, so the change takes effect without a reload.

## Plan limits across the console

`GET /billing/limits/{id}` feeds the access module. Every control a plan gates (new connection, backup schedules, monitoring history, AI) is disabled with "Your plan allows N" and a link to the plans page, before the user tries. A 402 or a limit error from any domain is still handled where it happens, because limits can change between the read and the action.

## Invoices

- Lists with status (`draft`, `open`, `paid`, `void`, `uncollectible`), amount (`amount_display`) and dates.
- **Download PDF** calls the PDF route: `ready` opens `pdf_url`; `pending` shows "Preparing your PDF, we'll email it too" and offers a retry; `failed` offers a retry; `billing_profile_incomplete` lists `meta.missing_fields` and links to the billing profile.

## Billing profile

Legal name, address, tax ID and VAT number, for the workspace or the person. `PATCH` sends only changed fields and creates the profile on first save; a 404 on read means "not set up yet" and shows the empty form.

## Payment methods

Listed and deleted on `/account/billing` (deletion confirmed). Only tokenized references from the provider can be saved, so the console offers no "add card" form until the provider's tokenization is in place (open question 2).

## Open backend questions

1. **Paying for an upgrade.** An upgrade only records `pending_plan_code` and takes effect "after the next successful payment". Does the next renewal charge the new plan's price in full, is there proration, and is there a way to upgrade immediately with a payment now? The answer decides whether "Upgrade" is a scheduled change or a checkout.
2. **Saving a card.** `POST /billing/payment-instruments` accepts only provider references (a card fingerprint or provider session id), and checkout takes raw card details. Is there a provider tokenization step the console should run to save a card, and can checkout charge a saved instrument instead of new card details?
3. **Return page key.** After 3D Secure the provider redirects to `redirect_url`. Which query parameters does it add (for example `tx_ref` or `status`), and should the return page look the attempt up by `purchase_intent_id` (which the console must then put in `redirect_url` itself) or by `tx_ref`?
4. **Plan names.** `billing.md` uses `explorer`, `team`, `business`, `enterprise`; `query.md` and monitoring docs mention Explorer, Builder, Scale, Enterprise, and "Team plan" or "Business plan" gates. Which names are current, and is the catalogue's display name the one to show?
