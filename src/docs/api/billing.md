# Billing Documentation

## Overview

The billing domain records user/workspace purchase intents, creates provider checkout sessions, processes provider webhooks, and fulfills paid entitlements. Checkout is intentionally provider-neutral internally: the router passes the configured Flutterwave adapter, while service/repository code stores durable billing state before calling external payment APIs.

Checkout routes (`POST /checkout`, `POST /workspace-slots/checkout`, `POST /workspace/{workspace_id}/ai-credits/refills/checkout`) accept raw card fields over TLS and charge the card directly via the Flutterwave v4 API; the backend encrypts card data with AES-256-GCM in memory and never persists or logs raw values. `POST /payment-instruments` is the exception: it accepts only provider-tokenized references and rejects raw card numbers.

Each billing account (workspace-scoped or personal) carries a legal/tax profile (`GET`/`PATCH /workspace/{workspace_id}/billing-account`, `GET`/`PATCH /billing-account`) used to render invoice PDFs. The two `.../invoices/{invoice_id}/pdf` routes generate PDFs on-demand, idempotently reusing a still-fresh (14-day) generation and falling back to background completion (with an email on completion) when generation doesn't finish within the request's time budget.

### Base URL

```txt
/api/v1/billing
```

### Authentication

All routes require `Authorization: Bearer <access_token>`.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `idempotency_key_required` | 400 | `idempotency_key` | `{}` | Checkout or purchase intent request omitted or blank `idempotency_key`. Missing request body fields are FastAPI `422` validation errors. |
| `idempotency_key_too_long` | 400 | `idempotency_key` | `{}` | `idempotency_key` exceeds 160 characters. |
| `invalid_idempotency_key` | 400 | `idempotency_key` | `{}` | Purchase intent idempotency key contains control characters or is blank after trimming. |
| `idempotency_conflict` | 409 | `idempotency_key` | `{}` | Existing purchase intent or payment instrument with the same idempotency key has a different payload. |
| `intent_not_reusable` | 409 | `purchase_intent_id` | `{}` | A consumed, failed, expired, or cancelled purchase intent was reused. |
| `checkout_intent_not_reusable` | 409 | `checkout_intent_id` | `{}` | A completed, expired, or cancelled checkout session was reused. |
| `checkout_intent_consumed` | 409 | `checkout_intent_id` | `{}` | A consumed checkout intent was reused. Distinct from `checkout_intent_not_reusable`. |
| `checkout_in_progress` | 409 | `checkout_intent_id` | `{}` | A pending checkout session is already being created and has not expired. |
| `checkout_intent_not_found` | 404 | — | `{}` | `POST /checkout/{checkout_intent_id}/authorize` called with a checkout that doesn't exist or belongs to another user. |
| `checkout_authorization_mismatch` | 409 | — | `{"pending_authorization": "..."}` | Submitted authorization `kind` doesn't match what the checkout is actually waiting on; `meta.pending_authorization` carries the correct value. |
| `redirect_url_required` | 400 | `redirect_url` | `{}` | Checkout request omitted `redirect_url`. |
| `invalid_redirect_url` | 400 | `redirect_url` | `{}` | Redirect URL is not HTTPS, contains credentials, has no host, has an invalid port, or is outside configured app/CORS origins. |
| `unsupported_product_type` | 400 | `product_type` | `{}` | Product type is not one of `subscription`, `workspace_slot`, or `ai_refill`. |
| `unsupported_product` | 404 | `product_code` | `{}` | Product code does not match a canonical catalog entry for the given product type. |
| `checkout_plan_unsupported` | 400 | `product_code` | `{}` | Subscription checkout attempted for a non-paid plan (e.g. `explorer` or `enterprise`). |
| `checkout_product_type_unsupported` | 400 | `product_type` | `{}` | A product-specific checkout route was called with a mismatched product type. |
| `product_unavailable` | 400 | `product_type`/`product_code` | `{}` | A catalog product is disabled or in maintenance. |
| `sales_contact_required` | 400 | `product_type`/`product_code` | `{}` | A catalog product is sales-only or has a zero self-serve price. |
| `product_price_unavailable` | 503 | `product_code` | `{}` | Price is not available for the requested product and currency combination. |
| `workspace_required` | 400 | `workspace_id` | `{}` | Product requires a workspace but `workspace_id` was omitted. |
| `workspace_id_required` | 400 | `workspace_id` | `{}` | `workspace_id` is required but was not provided (purchase intent context). |
| `payment_provider_timeout` | 504 | `checkout_intent_id` | `{"can_retry": true, "checkout_intent_id": "..."}` | Flutterwave timed out while creating checkout. Transient — safe to retry. |
| `payment_provider_unavailable` | 503 | `checkout_intent_id` | `{"can_retry": true, "checkout_intent_id": "..."}` | Flutterwave returned a **5xx** or a network/connection failure. Transient — safe to retry. |
| `payment_provider_rejected` | 502 | `checkout_intent_id` | `{"can_retry": false, "provider_status": 400, "checkout_intent_id": "..."}` | Flutterwave returned a **4xx** (rejected the checkout request, e.g. invalid redirect URL, invalid card). Permanent for this request — do **not** retry; `provider_status` carries the upstream HTTP status. |
| `payment_instrument_access_denied` | 403 | — | `{}` | Caller is not an interactive `access_token` user (e.g. share-link or API-key principal). |
| `card_fingerprint_owner_conflict` | 409 | `provider_card_fingerprint` | `{}` | Provider card fingerprint already belongs to another user. |
| `card_fingerprint_payload_conflict` | 409 | `provider_card_fingerprint` | `{}` | Provider card fingerprint already exists with a different payload. |
| `not_found` | 404 | — | `{}` | Caller is not a workspace member or not an owner/admin. Returns 404 to prevent workspace enumeration. Exception: `GET /workspace/{workspace_id}/ai-credits` answers a member below admin with `403 INSUFFICIENT_ROLE` and keeps `404` for non-members. |
| `billing_account_not_found` | 404 | — | `{}` | `GET` billing-account route called before any billing account exists for that workspace/user. `PATCH` never returns this — it creates the account instead. |
| `billing_profile_incomplete` | 400 | — | `{"missing_fields": ["legal_name", ...]}` | Invoice PDF generation requested before `legal_name`, `address_line1`, and `country` are all set on the relevant billing account. |
| `invoice_pdf_generation_failed` | 500 | — | `{}` | An unexpected error occurred while rendering or uploading the invoice PDF. Not returned for slow generation — that returns `200` with `status: "pending"` instead. |

---

## POST /checkout

Creates a direct card charge for a paid workspace subscription. The charge either completes synchronously, returns a `payment_link` for 3DS authentication, or returns `pending_authorization` for a PIN/OTP/AVS challenge that must be submitted via `POST /checkout/{checkout_intent_id}/authorize`.

### Frontend intent

Call this route when the user selects a paid workspace subscription plan and has entered their card details. Branch on the response in this order: if `pending_authorization` is non-null, collect the corresponding field from the user (PIN, OTP code, or address) and call `POST /checkout/{checkout_intent_id}/authorize`; else if `payment_link` is non-null, redirect the user there to complete 3DS; else the charge already reached a terminal state — branch on `status`. The frontend should treat `purchase_intent_id` as the durable billing operation id and may retry the same request with the same `idempotency_key` to recover the existing checkout session.

Card fields are submitted raw over TLS to this API. The backend encrypts them with AES-256-GCM immediately before calling Flutterwave and never persists or logs raw card values. This differs from `POST /payment-instruments`, which accepts only provider-tokenized references and rejects raw card numbers.

### Authentication

Bearer token required. The caller must be a workspace owner/admin for `workspace_id`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `product_type` | string | No | Must be `subscription`, default `subscription` | Kept for API compatibility; route rejects other product types. |
| `product_code` | string | Yes | Paid plan code (`team` or `business`) | `explorer`/free and `enterprise` are not checkout-supported. |
| `currency` | string | No | `USD` or `NGN`, default `USD` | Stored uppercase. |
| `redirect_url` | string | Yes | HTTPS URL on configured app/CORS origins | No credentials or non-configured hosts. |
| `workspace_id` | UUID | Yes | Workspace the user can administer | The workspace to bill. |
| `idempotency_key` | string | Yes | 1-160 nonblank chars | Must be stable for retries of the same checkout. |
| `card` | object | Yes | See card fields below | Raw card details. Encrypted server-side before reaching Flutterwave; never persisted or logged. |

`card` object fields:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `card.card_number` | string | Yes | 12-19 chars, digits only | Spaces are stripped before validation. |
| `card.expiry_month` | string | Yes | 1-2 chars, numeric `1`-`12` | Zero-padded server-side (`"3"` → `"03"`). |
| `card.expiry_year` | string | Yes | 2-4 chars, digits only | Two-digit or four-digit year. |
| `card.cvv` | string | Yes | 3-4 chars, digits only | Never persisted or logged. |

```json
{
  "product_type": "subscription",
  "product_code": "team",
  "currency": "USD",
  "redirect_url": "https://app.example.com/billing/callback",
  "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "idempotency_key": "checkout:team:2026-06-19T20:27:33Z",
  "card": {
    "card_number": "4111111111111111",
    "expiry_month": "09",
    "expiry_year": "2030",
    "cvv": "123"
  }
}
```

### Response

Status: `200`

The response returns the charge status, an optional 3DS/OTP redirect URL, and the internal IDs needed to reconcile webhooks and retries.

```json
{
  "status": "pending",
  "payment_link": "https://checkout.flutterwave.com/...",
  "pending_authorization": null,
  "tx_ref": "chg_8e90a1b2c3d4",
  "purchase_intent_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "checkout_intent_id": "8e90a1b2-c3d4-5e6f-7a8b-9c0d1e2f3a4b",
  "amount_minor": 3900,
  "amount": "39.00",
  "amount_decimal": "39.00",
  "amount_display": "$39.00",
  "currency": "USD",
  "product_type": "subscription",
  "product_code": "team",
  "expires_at": "2026-06-19T20:57:33.624930+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | Provider charge status: `succeeded`, `pending`, `failed`, or `voided`. `pending` when the charge awaits 3DS, PIN/OTP/AVS authorization, or webhook settlement. |
| `payment_link` | string or null | 3DS redirect URL the user must be sent to. Null when the charge completed synchronously or when `pending_authorization` is set instead — branch on `pending_authorization` first, then `status`. |
| `pending_authorization` | string or null | One of `pin`, `otp`, `avs` when the card issuer requires an additional authorization step before the charge can complete. Null when no such step is pending. When set, collect the relevant fields from the user and call `POST /checkout/{checkout_intent_id}/authorize`. |
| `tx_ref` | string | Flutterwave charge id for this checkout session. Use it to reconcile webhook events. |
| `purchase_intent_id` | UUID | Durable internal purchase intent id. |
| `checkout_intent_id` | UUID | Durable internal checkout session id. |
| `amount_minor` | integer | Amount in minor currency units. |
| `amount` | string | Decimal string, e.g. `29.00`. |
| `amount_decimal` | string | Decimal string alias for clients that need a decimal-formatted amount. |
| `amount_display` | string | Currency-formatted display amount, e.g. `$39.00`. |
| `currency` | string | `USD` or `NGN`. |
| `product_type` | string | Resolved product type. |
| `product_code` | Resolved plan/product code | Normalized plan code for subscriptions. |
| `expires_at` | string or null | Checkout/session expiry timestamp when known. |

### Backend behavior

- Validates that `product_type` resolves to `subscription` and `product_code` is a paid checkout-supported plan.
- Validates `redirect_url` against configured app/CORS origins and requires HTTPS.
- Validates workspace admin access before creating billing state.
- Creates or reuses a `PurchaseIntent` using the idempotency key.
- Commits `PurchaseIntent` and its billing account before calling Flutterwave.
- Encrypts the raw card fields with AES-256-GCM (Flutterwave dashboard encryption key) in memory; raw values are never persisted or logged.
- Calls the Flutterwave v4 API: resolves the provider customer, registers an encrypted card payment method, then creates a direct charge. A synchronous `succeeded` charge returns a null `payment_link` and null `pending_authorization`; a charge requiring 3DS returns the provider's redirect URL as `payment_link`; a charge requiring PIN, OTP, or AVS (address verification) returns the corresponding value (`pin`/`otp`/`avs`) in `pending_authorization` instead, with `payment_link` staying null until that step is submitted via `POST /checkout/{checkout_intent_id}/authorize`.
- The provider customer is created exactly once per `(user, provider)` and cached internally; subsequent checkouts reuse the stored customer id instead of recreating it. This resolution is idempotent — a provider "customer already exists" conflict is transparently resolved to the existing customer and never surfaces as an error. None of this is visible in the request or response contract.
- Creates or reuses exactly one `CheckoutIntent` per `(purchase_intent_id, provider)`.
- Returns an existing checkout session for `checkout_created` intents instead of creating a duplicate provider session.
- Rejects reuse of completed, expired, or cancelled checkout intents.
- Records provider timeout/unavailable errors on `CheckoutIntent` before raising a mapped HTTP error.
- Rate-limited to 3 requests per 10 minutes per identity/key.

### Frontend behavior

- Store `purchase_intent_id` and `checkout_intent_id` for callback/webhook reconciliation and retry recovery.
- Branch in this order: if `pending_authorization` is non-null, prompt the user for the corresponding field (PIN, OTP code, or billing address) and call `POST /checkout/{checkout_intent_id}/authorize` — see that route for the full flow. Else if `payment_link` is non-null, redirect the user there to complete 3DS. Else branch on `status`: `succeeded` means paid (fulfillment still completes via webhook), `failed`/`voided` are terminal failures, `pending` means await webhook settlement.
- Never store or log the raw `card` values on the client beyond the duration of the request.
- Retry with the same `idempotency_key` if the request fails after internal commit but before the frontend receives the response.
- Do not retry a completed, expired, or cancelled `checkout_intent_id`; create a new purchase intent instead.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Checkout session created or reused. |
| `400` | Invalid product, redirect URL, missing idempotency key, unsupported plan, or missing workspace. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `409` | Idempotency conflict, closed intent reuse, consumed checkout reuse, duplicate checkout attempt in progress, or terminal checkout reuse. |
| `429` | Rate limit exceeded. |
| `502` | Provider rejected the request (Flutterwave 4xx). Not retryable — see `payment_provider_rejected`. |
| `503` | Provider unavailable (Flutterwave 5xx/network) or product price unavailable. |
| `504` | Provider timeout. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `idempotency_key_required` | 400 | `idempotency_key` is missing or blank. |
| `idempotency_key_too_long` | 400 | `idempotency_key` exceeds 160 characters. |
| `invalid_idempotency_key` | 400 | `idempotency_key` contains control characters. |
| `idempotency_conflict` | 409 | Idempotency key conflicts with another checkout payload. |
| `intent_not_reusable` | 409 | Purchase intent is consumed, failed, expired, or cancelled. |
| `checkout_intent_not_reusable` | 409 | Checkout session is completed, expired, or cancelled. |
| `checkout_intent_consumed` | 409 | Checkout session is consumed. |
| `checkout_in_progress` | 409 | A pending checkout session already exists. |
| `redirect_url_required` | 400 | `redirect_url` is missing. |
| `invalid_redirect_url` | 400 | `redirect_url` is not HTTPS, contains credentials, has no host, has an invalid port, or is not on an allowed origin. |
| `checkout_plan_unsupported` | 400 | Only paid workspace plans (`team`, `business`) can be checked out. |
| `unsupported_product_type` | 400 | `product_type` is not `subscription`. |
| `product_unavailable` | 400 | Product is disabled or in maintenance. |
| `sales_contact_required` | 400 | Product requires contacting sales. |
| `product_price_unavailable` | 503 | Price not available for this product and currency. |
| `workspace_required` | 400 | `workspace_id` is required for this product. |
| `payment_provider_timeout` | 504 | Flutterwave timed out. `meta.can_retry` is `true` — safe to retry. |
| `payment_provider_unavailable` | 503 | Flutterwave returned a 5xx or a network failure. `meta.can_retry` is `true` — safe to retry. |
| `payment_provider_rejected` | 502 | Flutterwave returned a 4xx (e.g. invalid redirect URL, invalid card). `meta.can_retry` is `false` and `meta.provider_status` carries the upstream status — do **not** retry; surface the failure to the user. |
| `not_found` | 404 | Workspace not found or caller is not an owner/admin. |

### Error Response Shape

```json
{
  "detail": {
    "code": "idempotency_conflict",
    "message": "Idempotency key conflicts with another checkout payload.",
    "meta": {}
  }
}
```

## POST /checkout/{checkout_intent_id}/authorize

Submits the additional authorization step (PIN, OTP, or AVS address) that a checkout's `pending_authorization` field indicated is required, continuing an in-progress card charge started by `POST /checkout` (or any other checkout route).

### Frontend intent

Call this route only after a checkout response returned a non-null `pending_authorization`. Collect the field matching that value from the user — a card PIN, a bank-issued OTP code, or a billing address — and submit it here. The response has the exact same shape as `POST /checkout`'s response, since it's the same charge continuing forward: it may resolve immediately (`status` terminal, both `payment_link` and `pending_authorization` null), redirect to 3DS (`payment_link` set), or require yet another authorization step (`pending_authorization` set again — PIN challenges commonly chain directly into an OTP challenge). Keep calling this route in a loop, branching the same way as `POST /checkout`, until both are null and `status` is terminal.

### Authentication

Bearer token required. The caller must be the same user who owns the underlying purchase intent — this is not workspace-role gated the way `POST /checkout` is, since authorization here is scoped to "did you start this checkout," not "can you administer this workspace."

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `checkout_intent_id` | UUID | Yes | Valid UUID | The `checkout_intent_id` returned by the checkout response that had a non-null `pending_authorization`. |

Body: `application/json`. Exactly one of `pin`, `otp_code`, `avs_address` must be present, matching `kind`.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `kind` | string | Yes | One of `pin`, `otp`, `avs` | Must match the checkout's current `pending_authorization` value exactly, or the request is rejected with `409 checkout_authorization_mismatch`. |
| `pin` | string | Conditional | 4-12 chars | Required when `kind="pin"`. Raw value submitted over TLS; encrypted server-side with AES-256-GCM immediately before forwarding to Flutterwave — never persisted or logged, same handling as `POST /checkout`'s raw card fields. |
| `otp_code` | string | Conditional | 4-8 chars | Required when `kind="otp"`. Forwarded to Flutterwave as-is — OTP codes are short-lived bank-issued codes, not persisted credentials, so no server-side encryption is applied. |
| `avs_address` | object | Conditional | See below | Required when `kind="avs"`. |

`avs_address` object fields:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `avs_address.line1` | string | Yes | 1-255 chars | — |
| `avs_address.line2` | string | No | Max 255 chars | — |
| `avs_address.city` | string | Yes | 1-120 chars | — |
| `avs_address.state` | string | Yes | 1-120 chars | — |
| `avs_address.country` | string | Yes | Exactly 2 alphabetic chars | Normalized to uppercase server-side. |
| `avs_address.postal_code` | string | Yes | 1-32 chars | — |

```json
{
  "kind": "pin",
  "pin": "1234"
}
```

```json
{
  "kind": "otp",
  "otp_code": "123456"
}
```

```json
{
  "kind": "avs",
  "avs_address": {
    "line1": "221B Baker Street",
    "city": "Gotham",
    "state": "Colorado",
    "country": "US",
    "postal_code": "94105"
  }
}
```

### Response

Status: `200`

Identical shape to `POST /checkout`'s response — see that section's field table. The same `checkout_intent_id`/`purchase_intent_id` are echoed back; `status`, `payment_link`, and `pending_authorization` reflect the charge's state after this authorization step.

### Backend behavior

- Resolves the `CheckoutIntent` by `checkout_intent_id` and verifies the caller is the purchase intent's original actor — returns `404 checkout_intent_not_found` (not `403`) for both a nonexistent checkout and one owned by another user, to avoid leaking existence.
- Rejects with `409 checkout_authorization_mismatch` if the submitted `kind` doesn't match the checkout's currently stored `pending_authorization` (e.g. submitting an OTP for a charge actually waiting on a PIN, or one that's already resolved) — this is checked before any call to Flutterwave.
- For `kind="pin"`: encrypts the raw PIN with AES-256-GCM (Flutterwave dashboard encryption key, fresh nonce per call) in memory before forwarding.
- Calls Flutterwave's `PUT /charges/{id}` with the encrypted/raw authorization payload, then re-interprets the returned charge's `next_action` using the same logic as `POST /checkout` — a PIN submission commonly returns a new `pending_authorization: "otp"` rather than resolving immediately, since PIN+OTP is one combined bank-side flow.
- Provider errors are classified the same way as `POST /checkout` (`payment_provider_rejected`/`payment_provider_unavailable`/`payment_provider_timeout`).

### Frontend behavior

- Never submit this route speculatively — only after the checkout response actually set `pending_authorization`, and only with the matching `kind`.
- After a `pin` submission, expect `pending_authorization` to often become `"otp"` rather than the charge resolving — re-prompt for the OTP and call this route again rather than treating a non-terminal response as an error.
- Never persist or log the raw `pin` value on the client beyond the duration of the request.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Authorization step submitted; check `status`/`payment_link`/`pending_authorization` for the charge's new state. |
| `401` | Missing or invalid bearer token. |
| `404` | Checkout not found, or not owned by the caller. |
| `409` | `checkout_authorization_mismatch` — submitted `kind` doesn't match the checkout's current `pending_authorization`. |
| `422` | Request body failed validation (e.g. missing `pin` when `kind="pin"`, `avs_address.country` not 2 letters). |
| `429` | Rate limit exceeded. |
| `502` | Provider rejected the request (Flutterwave 4xx). Not retryable. |
| `503` | Provider unavailable (Flutterwave 5xx/network). |
| `504` | Provider timeout. |

### Error Codes

| Code | HTTP | `meta` | When |
| --- | --- | --- | --- |
| `checkout_intent_not_found` | 404 | `{}` | Checkout does not exist, or exists but belongs to a different user. |
| `checkout_authorization_mismatch` | 409 | `{"pending_authorization": "..."}` | Submitted `kind` doesn't match what the checkout is actually waiting on; `meta.pending_authorization` carries the correct expected value. |
| `checkout_intent_not_reusable` | 409 | `{}` | Checkout has no provider charge reference to submit against. |

### Error Response Shape

```json
{
  "detail": {
    "code": "checkout_authorization_mismatch",
    "message": "This checkout is not awaiting a 'pin' authorization step.",
    "meta": {"pending_authorization": "otp"}
  }
}
```

## POST /webhooks/flutterwave

Receives payment event webhooks from Flutterwave and drives fulfillment of the corresponding purchase. This is the only billing route that is unauthenticated — security is provided by HMAC-SHA256 signature verification.

### Frontend intent

This route is never called by the frontend. It is called by Flutterwave's server when a charge completes, fails, or is refunded. The frontend's role is to complete the checkout flow started by `POST /checkout` (redirecting to `payment_link` when 3DS/OTP is required); Flutterwave redirects the user back to the app and independently sends a webhook to this endpoint.

### Authentication

Public. No bearer token. Authenticated by the `flutterwave-signature` header. Flutterwave HMAC-SHA256 signs the raw request body using the secret hash configured on the dashboard, then base64-encodes the digest and sends it as this header. Requests with a missing or invalid signature are rejected with HTTP 401.

### Request

Headers:

| Header | Required | Notes |
| --- | --- | --- |
| `flutterwave-signature` | Yes | HMAC-SHA256 of the raw request body, base64-encoded. Flutterwave sets this on all webhook calls. |

No request body schema — the endpoint accepts raw bytes and delegates parsing to the Flutterwave provider adapter.

### Response

Status: `200` or `202`

```json
{"status": "ok"}
```

| Field | Type | Notes |
| --- | --- | --- |
| `status` | string | `"ok"` on successful processing; `"accepted"` on in-flight non-terminal events. |

**Note:** Do not act on the response body. Flutterwave uses HTTP status codes (2xx = success, 4xx/5xx = retry) to drive its retry logic. Internal `event_status` values are **not** exposed in the response.

### Backend behavior

The handler performs these steps in order:

1. **Signature verification** — Rejects the request with HTTP 401 if `flutterwave-signature` is missing or does not match `base64(HMAC-SHA256(FLUTTERWAVE_WEBHOOK_SECRET, raw_body))`. Uses constant-time comparison to prevent timing attacks.
2. **Atomic event claim** — `create_webhook_event` uses `INSERT ... ON CONFLICT DO UPDATE` to atomically create a `WebhookEvent` row with status `received` or, if one already exists with status `received`, atomically transition it to `processing` and increment `attempt_count`. Two concurrent requests for the same event are serialized at the database level — only one can claim it.
3. **Event deduplication** — If the event was already `processed`, `duplicate`, `rejected`, or `failed`, it is returned immediately without further processing.
4. **Charge verification** — Calls Flutterwave's v4 `GET /charges/{charge_id}` API (authenticated via OAuth2 client-credentials). If verification fails, the webhook event is marked `failed` and the `PurchaseIntent`/`CheckoutIntent` are set to terminal status `failed` to prevent retry storms. Fulfillment proceeds only when the verified charge status is `succeeded`.
5. **Checkout resolution** — Looks up the `CheckoutIntent` by `tx_ref` from the verified payment metadata, or by the `fallback_key` (`tx_ref`) from the raw webhook payload. Returns `rejected` if no matching checkout is found.
6. **Payment validation** — Validates that the verified payment's amount, currency, `workspace_id`, `actor_user_id`, and `product_type` match the `PurchaseIntent`. A recovery path handles the edge case where the Flutterwave checkout session expired before the user completed payment but Flutterwave still charged them.
7. **Fulfillment** — Calls `fulfill_verified_payment` which:
   - Creates or reuses a `BillingAccount`
   - Creates an `Invoice` (status `paid`)
   - Creates a `BillingPayment` (status `successful`)
   - Routes to one of three fulfillment paths:
     - `subscription` → creates/updates `BillingSubscription`, closes old entitlement snapshot, writes new one, updates workspace billing tier, allocates subdomain if needed, bumps auth version
     - `workspace_slot` → atomically increments `users.workspace_slots_total`, writes ledger entry, dispatches user notification
     - `ai_refill` → creates `AiCreditGrant` with 90-day expiry and rollover deadline
   - Marks `CheckoutIntent` as `completed`, `PurchaseIntent` as `consumed`, and `WebhookEvent` as `processed`
8. **Notifications** — Dispatches in-app and email notifications via the outbox pattern, deferred until the parent transaction commits so notifications are only sent for successfully fulfilled payments.

### Concurrency guarantees

- The `INSERT ... ON CONFLICT DO UPDATE` pattern ensures only one request can claim a `received` event for processing.
- `create_subscription(for_update=True)` serialises concurrent subscription fulfillments on the same workspace.
- `allocate_workspace_subdomain(max_attempts=100)` uses `SELECT FOR UPDATE` on each loop iteration and has an upper bound.
- `get_or_create_billing_account` catches `IntegrityError` on concurrent inserts and retries the read.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Event processed, duplicate, or pending (payment settled or already known). |
| `202` | Event is still processing (non-terminal internal state, should not occur in normal flow). |
| `400` | Event was rejected (no matching checkout, validation failure, etc.). |
| `401` | Missing or invalid `flutterwave-signature` header. |
| `500` | Event processing failed (provider verification error or unhandled exception). |
| `409` | The webhook refers to a purchase intent that is no longer valid. |

### Flutterwave retry behavior

Flutterwave retries webhook calls on non-2xx responses with exponential backoff. The endpoint is designed so that:
- **Successful fulfillment** → HTTP 200 → Flutterwave stops retrying.
- **Validation failure (bad tx_ref, etc.)** → HTTP 400 → Flutterwave may retry but the `PurchaseIntent`/`CheckoutIntent` remain in terminal state and subsequent retries are no-ops.
- **Verification failure** → HTTP 500 → Flutterwave retries. The intent/checkout are marked `failed` on the first attempt, so retries produce the same result without duplicate records.

### Error Response Shape

```json
{
  "error": "Webhook rejected.",
  "code": "WEBHOOK_REJECTED",
  "detail": {
    "code": "WEBHOOK_REJECTED",
    "message": "Webhook rejected."
  },
  "request_id": "6c1f..."
}
```

---

## GET /products

Returns the public billing product catalog.

### Frontend intent

Call this route when the UI needs to render billing plans, one-time products, prices, entitlements, limits, and checkout availability before the user starts a purchase flow. This route is safe to call without a signed-in user because it exposes only catalog data and does not return account state.

### Authentication

Public. No bearer token is required.

### Request

No request body, query parameters, or path parameters.

### Response

Status: `200`

The response is a list of validated catalog entries. Each entry describes one billable product or subscription plan and includes currency-keyed prices, entitlement limits, feature flags, provider support, and checkout availability.

```json
[
  {
    "product_type": "subscription",
    "product_code": "team",
    "description": "Team workspace subscription",
    "prices": {
      "USD": {
        "amount_minor": 3900,
        "amount": "39.00",
        "amount_display": "$39.00"
      },
      "NGN": {
        "amount_minor": 4680000,
        "amount": "46800.00",
        "amount_display": "₦46,800"
      }
    },
    "limits": {
      "connections": 30,
      "workspace_members": 15
    },
    "features": ["basic_editor", "ai_assist", "team_collab"],
    "eligibility": {
      "requires_workspace_admin": true,
      "workspace_owned": true
    },
    "provider_support": ["flutterwave"],
    "checkout_supported": true
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `product_type` | string | Product family: `subscription`, `workspace_slot`, or `ai_refill`. |
| `product_code` | string | Stable product identifier used by checkout and purchase routes. |
| `description` | string | Human-readable product label. |
| `prices` | object | Currency-keyed prices. `amount_minor` is the minor-unit integer used for payment creation; `amount` and `amount_display` are formatting helpers. |
| `limits` | object | Entitlement limits associated with the product. |
| `features` | array | Feature flags/entitlements associated with the product. |
| `eligibility` | object | Product-specific purchase eligibility hints. |
| `provider_support` | array | Payment providers that can fulfill checkout for this product. |
| `checkout_supported` | boolean | Whether the product can be purchased through checkout. |

### Backend behavior

- Reads the validated billing catalog from `domains/billing/constants.py`.
- Joins product catalog metadata with `PRODUCT_PRICES`.
- Fails fast at import time if catalog metadata, prices, currencies, or provider support are malformed.
- Does not authenticate the caller, read the database, call payment providers, or return user-specific billing state.

### Frontend behavior

- Treat this response as public, cached catalog data rather than account state.
- Use `product_type` and `product_code` as stable identifiers when creating checkout or purchase intents.
- Use `checkout_supported` and `provider_support` to decide whether to show a checkout flow.
- Do not infer subscription ownership, entitlement activation, or payment history from this route.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Catalog returned successfully. |
| `500` | Catalog configuration is invalid. This should fail during import/validation before production traffic depends on it. |

### Error Response Shape

```json
{
  "error": "An unexpected error occurred. Our team has been notified.",
  "code": "INTERNAL_ERROR",
  "detail": {
    "code": "INTERNAL_ERROR",
    "message": "An unexpected error occurred. Our team has been notified."
  },
  "request_id": "6c1f..."
}
```

### Error Code

Catalog validation failures are configuration errors and are not exposed as stable client error codes. They should be surfaced to operators through startup/import failure logs.

---

## GET /products/{product_type}/{product_code}

Returns one public billing product from the validated billing catalog.

### Frontend intent

Call this route when the UI needs to render or refresh the details for a single billing product before a purchase, upgrade, add-on, or AI refill flow. This route is safe to call without a signed-in user because it exposes only catalog data and does not return account state.

### Authentication

Public. No bearer token is required.

### Request

No request body. This route uses two canonical lowercase path parameters.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `product_type` | string | Yes | Must be one of `subscription`, `workspace_slot`, or `ai_refill`. Case-sensitive; use lowercase catalog values. | Product family. |
| `product_code` | string | Yes | Must be a canonical product code for the selected `product_type`. Case-sensitive; use lowercase catalog values. | Stable catalog identifier. |

```text
GET /api/v1/billing/products/subscription/team
GET /api/v1/billing/products/workspace_slot/extra_workspace_slot
GET /api/v1/billing/products/ai_refill/ai_refill_5000
```

### Response

Status: `200`

The response is one validated catalog entry. It describes the product, its currency-keyed prices, entitlement limits, feature flags, eligibility hints, provider support, and current catalog availability.

```json
{
  "product_type": "subscription",
  "product_code": "team",
  "description": "Team workspace subscription",
  "prices": {
    "USD": {
      "amount_minor": 3900,
      "amount": "39.00",
      "amount_display": "$39.00"
    },
    "NGN": {
      "amount_minor": 4680000,
      "amount": "46800.00",
      "amount_display": "₦46,800"
    }
  },
  "limits": {
    "connections": 30,
    "workspace_members": 15
  },
  "features": ["basic_editor", "ai_assist", "team_collab"],
  "eligibility": {
    "requires_workspace_admin": true,
    "workspace_owned": true
  },
  "provider_support": ["flutterwave"],
  "availability": {
    "mode": "enabled",
    "checkout_supported": true,
    "requires_sales": false
  },
  "checkout_supported": true,
  "catalog_version": "2026-06-20"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `product_type` | string | Product family: `subscription`, `workspace_slot`, or `ai_refill`. |
| `product_code` | string | Stable product identifier used by checkout and purchase routes. |
| `description` | string | Human-readable product label. |
| `prices` | object | Currency-keyed prices. `amount_minor` is the minor-unit integer used for payment creation; `amount` and `amount_display` are formatting helpers. |
| `limits` | object | Entitlement limits associated with the product. |
| `features` | array | Feature flags/entitlements associated with the product. |
| `eligibility` | object | Product-specific purchase eligibility hints. |
| `provider_support` | array | Payment providers that can fulfill checkout for this product. |
| `availability.mode` | string | Current catalog availability mode: `enabled`, `disabled`, `sales_only`, or `maintenance`. |
| `availability.checkout_supported` | boolean | Whether checkout is currently available for this catalog entry. This combines static checkout support with `availability.mode`. |
| `availability.requires_sales` | boolean | Whether the product should route the user toward sales/contact flow instead of direct checkout. |
| `checkout_supported` | boolean | Convenience field matching `availability.checkout_supported`. |
| `catalog_version` | string | Version/date tag for the catalog shape used to build this response. |

### Backend behavior

- Reads the validated billing catalog from `domains/billing/constants.py`.
- Joins product catalog metadata with `PRODUCT_PRICES`.
- Returns the same product response shape as `GET /products`, but for a single catalog entry.
- Fails fast at import time if catalog metadata, prices, currencies, provider support, or availability mode are malformed.
- Requires canonical lowercase path values; mixed-case `product_type` or `product_code` is treated as not found.
- Does not authenticate the caller, read the database, call payment providers, or return user-specific billing state.

### Frontend behavior

- Treat this response as public, cached catalog data rather than account state.
- Use `product_type` and `product_code` as stable identifiers when creating checkout or purchase intents.
- Use `availability.mode`, `availability.checkout_supported`, `checkout_supported`, and `availability.requires_sales` to decide whether to show checkout, sales contact, or an unavailable-product state.
- Use `catalog_version` for cache invalidation or catalog-change detection when needed.
- Do not infer subscription ownership, entitlement activation, or payment history from this route.

### Status Codes

| Code | When |
| --- | --- | --- |
| `200` | Product returned successfully. |
| `404` | `product_type` or `product_code` does not match a canonical catalog entry. |
| `500` | Catalog configuration is invalid. This should fail during import/validation before production traffic depends on it. |

### Error Response Shape

#### 404 product not found

```json
{
  "detail": {
    "code": "PRODUCT_NOT_FOUND",
    "message": "Unsupported billing product.",
    "meta": {
      "product_type": "subscription",
      "product_code": "not-real"
    }
  }
}
```

#### 500 catalog configuration invalid

```json
{
  "error": "An unexpected error occurred. Our team has been notified.",
  "code": "INTERNAL_ERROR",
  "detail": {
    "code": "INTERNAL_ERROR",
    "message": "An unexpected error occurred. Our team has been notified."
  },
  "request_id": "6c1f..."
}
```

### Error Code

| Code | When |
| --- | --- |
| `PRODUCT_NOT_FOUND` | The requested `product_type`/`product_code` pair is not a canonical catalog entry. |

Catalog validation failures are configuration errors and are not exposed as stable client error codes. They should be surfaced to operators through startup/import failure logs.

---

## GET /plans

Returns the list of canonical subscription plans and their runtime metadata (prices, limits, features, and whether checkout is supported for that plan). This endpoint is a lightweight complement to the catalog endpoints and is intended for UI flows that only need plan-level information rather than full product SKUs.

### Frontend intent

Call this route when the UI needs to render available subscription tiers (for example in plan comparison screens or subscription pickers). The response is public and stable across releases; use `plan_code` as the canonical identifier when scheduling upgrades/downgrades.

### Authentication

Public. No bearer token required.

### Request

No request body or query parameters.

### Response

Status: `200`

The response is a list of plans with their normalized codes, prices, entitlement limits, feature flags, and whether checkout is supported for the plan.

```json
[
  {
    "tier": "team",
    "plan_code": "team",
    "prices": {
      "USD": 3900,
      "NGN": 4680000
    },
    "limits": {
      "connections": 30,
      "workspace_members": 15
    },
    "features": ["basic_editor", "ai_assist", "team_collab"],
    "checkout_supported": true
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `tier` | string | Normalized plan tier identifier (same as `plan_code`). |
| `plan_code` | string | Canonical plan code used when scheduling upgrades/downgrades. |
| `prices` | object | Price map keyed by currency. Values are minor-unit integers (e.g. cents, kobo). |
| `limits` | object | Every plan limit (see **Plan limits** below). |
| `features` | array | Feature flags enabled for the plan. |
| `checkout_supported` | boolean | Whether the plan supports direct checkout flows (e.g. `team` and `business`). |

### Backend behavior

- Composes the plan list from `domains/billing.constants.PlanCode`, `TIER_PRICES`, `TIER_LIMITS`, and `TIER_FEATURES`.
- `checkout_supported` is computed server-side and is true for plans that can be purchased via the checkout endpoints (currently `team` and `business`).
- This endpoint does not call payment providers or return user-specific billing state.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Canonical plan list retrieved successfully. |
| `500` | Internal server error. |

## GET /me/{workspace_id}

Returns a workspace's current plan tier plus its active subscription and resolved entitlements in one call — the "what tier is this workspace, and what does it get" endpoint.

### Frontend intent

Call this route for a single-request summary of a workspace's billing state: tier, subscription lifecycle snapshot, and entitlements together. For subscription-lifecycle detail alone (grace period, pending plan change, cancellation schedule) without entitlements, use `GET /workspace/{workspace_id}/subscription`. For entitlement limits/features alone without subscription detail, use `GET /billing/limits/{workspace_id}`.

### Authentication

Bearer token required. The caller must be a member of `workspace_id` (any role — not admin-only, unlike the billing-account and subscription-lifecycle endpoints).

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace to summarize. |

No request body or query parameters.

### Response

Status: `200`

```json
{
  "tier": "team",
  "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "status": "active",
  "billing_currency": "USD",
  "subscription": {
    "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "plan_code": "team",
    "status": "active",
    "current_period_start": "2026-06-01T00:00:00+00:00",
    "current_period_end": "2026-07-01T00:00:00+00:00",
    "grace_period_started_at": null,
    "grace_period_ends_at": null,
    "pending_plan_code": null,
    "cancel_at_period_end": false,
    "cancelled_at": null
  },
  "entitlements": {
    "plan_code": "team",
    "tier": "team",
    "status": "active",
    "limits": {
      "connections": 30,
      "backups": 300,
      "backup_retention_days": 90,
      "max_backup_storage_bytes": 53687091200,
      "max_concurrent_backup_jobs": 2,
      "max_monthly_egress_bytes": 107374182400,
      "can_schedule_backups": true,
      "can_keep_alive": true,
      "min_backup_interval_seconds": 21600,
      "workspace_members": 15,
      "saved_queries": 1500,
      "ai_requests_per_day": 500,
      "streaming_rows": 5000000,
      "query_timeout_seconds": 300,
      "export_max_rows": 200000,
      "max_concurrent_imports": 3,
      "max_import_rows_per_job": 500000,
      "can_rewind": true,
      "rewind_max_hops": 20,
      "rewind_reversibility_min": "snapshot_required",
      "restore_reconcile_max_severity": "lossy",
      "pre_restore_local_only_forced": false,
      "pre_restore_retention_days_max": 7,
      "max_concurrent_restore_jobs": 2,
      "handpick_max_tables": 25,
      "can_run_shadow_restore": false,
      "can_run_simulation_dry_run": "reversible_only",
      "can_emergency_force_rewind": false,
      "can_require_approvals": true
    },
    "features": ["basic_editor", "ai_assist", "team_collab"],
    "source": "subscription"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `tier` | string | Resolved plan tier from `resolve_workspace_entitlements()`. |
| `workspace_id` | string or null | The requested workspace id, as a string. |
| `status` | string | Active subscription status, or `"explorer"` when there is no active subscription row (free tier). |
| `billing_currency` | string or null | Currency of the active subscription, if any. |
| `subscription` | object | Same shape as `GET /workspace/{workspace_id}/subscription`'s response — see that section for the full field table. |
| `entitlements` | object | Always present: `plan_code`, `tier`, `status` (`active`), `features`, `limits` (see **Plan limits** below) and `source`, one of `subscription`, `trial`, `enterprise_override`, `manual_adjustment`, `migration`, or `default_explorer` when the workspace has no snapshot. |

### Backend behavior

- Requires workspace membership via `_require_workspace_member()` — any active member, not just owner/admin.
- Calls `get_active_subscription()` (same query as `GET /workspace/{workspace_id}/subscription`) and `resolve_workspace_entitlements()`.
- Logs `billing_me_read` billing event for observability.

**Plan limits.** `limits` is one closed object with the same 30 keys for every plan, each an integer, a boolean, `null` where the plan has no cap, or a small enum: `connections`, `backups`, `backup_retention_days`, `max_backup_storage_bytes`, `max_concurrent_backup_jobs`, `max_monthly_egress_bytes`, `can_schedule_backups`, `can_keep_alive` (24/7 connection keep-alive pings), `min_backup_interval_seconds`, `workspace_members`, `saved_queries`, `ai_requests_per_day`, `streaming_rows`, `query_timeout_seconds`, `export_max_rows`, `max_concurrent_imports`, `max_import_rows_per_job`, `can_rewind`, `rewind_max_hops` (integer or `null`), `rewind_reversibility_min` (`reversible`, `snapshot_required`, `unsafe`), `restore_reconcile_max_severity` (`safe`, `lossy`, `destructive`), `pre_restore_local_only_forced`, `pre_restore_retention_days_max` (integer or `null`), `max_concurrent_restore_jobs`, `handpick_max_tables`, `can_run_shadow_restore`, `can_run_simulation_dry_run` (`none`, `reversible_only`, `any`), `can_emergency_force_rewind`, `can_require_approvals`, and `contact_sales` (`false` unless the plan is sold through sales). A snapshot written before a limit existed reads that limit from the current catalog.

### Status Codes

| Status | Condition |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid bearer token. |
| `404` | `workspace_id` does not exist, or the caller is not an active member of it (membership check fails closed, so this is indistinguishable from a genuinely missing workspace). |


## GET /limits/{workspace_id}

Returns a workspace's resolved entitlement limits and enabled features without subscription lifecycle detail — the lightweight counterpart to `GET /billing/me/{workspace_id}`.

### Frontend intent

Call this route when the UI only needs to check limits or feature flags (e.g. gating a "create connection" button against `limits.connections`) and doesn't need subscription/period detail.

### Authentication

Bearer token required. The caller must be a member of `workspace_id` (any role).

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace to resolve entitlements for. |

No request body or query parameters.

### Response

Status: `200`

```json
{
  "tier": "team",
  "limits": { "connections": 30, "workspace_members": 15 },
  "features": ["basic_editor", "ai_assist", "team_collab"]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `tier` | string | Resolved plan tier from `resolve_workspace_entitlements()`. |
| `limits` | object | Every plan limit for the workspace's current tier (see **Plan limits** below). |
| `features` | array | Feature flags enabled for the workspace's current tier. |

### Backend behavior

- Requires workspace membership via `_require_workspace_member()` — any active member.
- Calls `resolve_workspace_entitlements()` and returns its `tier`/`limits`/`features` directly.
- Logs `limits_read` billing event for observability.

### Status Codes

| Status | Condition |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid bearer token. |
| `404` | `workspace_id` does not exist, or the caller is not an active member of it. |


## POST /purchase-intents

Creates or reuses a durable `PurchaseIntent` without creating a provider checkout session.

### Frontend intent

Call this route when the UI needs an inspectable billing intent before or alongside checkout creation. The response is the minimal reconciliation record: intent id, product, expected amount, status, idempotency key, and timestamps. Retry the same request with the same `idempotency_key`; the endpoint returns the existing reusable intent instead of creating a duplicate.

### Authentication

Bearer token required. The caller must be a workspace owner/admin when `workspace_id` is provided for a workspace-scoped product. `workspace_slot` is actor-user scoped and may omit `workspace_id`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `product_type` | string | Yes | `subscription`, `workspace_slot`, or `ai_refill` | Product family. |
| `product_code` | string | Yes | Canonical lowercase product code | For example `team`, `business`, `extra_workspace_slot`, `ai_refill_1000`. |
| `currency` | string | Yes | `USD` or `NGN` | Stored uppercase. |
| `workspace_id` | UUID or null | Conditional | Required for `subscription` and `ai_refill`; optional for `workspace_slot` | Workspace-scoped products require owner/admin access. |
| `idempotency_key` | string | Yes | 1-160 nonblank chars, no control characters | Stable retry key for the same purchase intent. |

```json
{
  "product_type": "subscription",
  "product_code": "team",
  "currency": "USD",
  "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "idempotency_key": "purchase:team:2026-06-19T20:27:33Z"
}
```

### Response

Status: `200`

The response returns only the fields needed to reconcile the intent and retry safely.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "product_type": "subscription",
  "product_code": "team",
  "expected_amount_minor": 3900,
  "currency": "USD",
  "status": "pending",
  "idempotency_key": "purchase:team:2026-06-19T20:27:33Z",
  "created_at": "2026-06-19T20:27:33.624930+00:00",
  "updated_at": "2026-06-19T20:27:33.624930+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal purchase intent id. |
| `product_type` | string | Resolved product type. |
| `product_code` | string | Resolved plan/product code. |
| `expected_amount_minor` | integer | Server-side amount in minor currency units. |
| `currency` | string | `USD` or `NGN`. |
| `status` | string | Current intent lifecycle status. |
| `idempotency_key` | string | Normalized retry key. |
| `created_at` | string | Intent creation timestamp. |
| `updated_at` | string | Intent update timestamp. |

### Backend behavior

- Validates product, currency, and idempotency key at the request boundary.
- Rejects unknown request fields.
- Resolves product code and amount from the server-side catalog.
- Enforces catalog availability and refuses `disabled` or `maintenance` products.
- Requires `workspace_id` for workspace-scoped products.
- Requires workspace owner/admin access before mutating workspace billing state.
- Creates or reuses a `PurchaseIntent` using `(actor_user_id, idempotency_key)`.
- Recovers from concurrent duplicate inserts by rolling back and returning the existing reusable intent.
- Rejects terminal intent reuse and idempotency conflicts.
- Logs a billing event with a hashed idempotency key, not the raw key.
- Does not call Flutterwave and does not create a checkout session.

### Frontend behavior

- Store `id` and `idempotency_key` for reconciliation and retry recovery.
- Retry with the same `idempotency_key` if the request fails after internal commit but before the frontend receives the response.
- Do not reuse an idempotency key for a different product, workspace, currency, or amount.
- Treat `product_unavailable` or `sales_contact_required` as catalog/availability states, not payment failures.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Purchase intent created or reused. |
| `400` | Invalid product, unavailable catalog product, missing required workspace, or invalid idempotency key. |
| `404` | Workspace not found, caller is not an owner/admin, or unsupported product code. |
| `409` | Idempotency conflict or closed intent reuse. |
| `422` | FastAPI request validation failure, such as missing required body fields or unknown fields. |
| `429` | Rate limit exceeded. |
| `503` | Product price unavailable for the requested currency. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `idempotency_key_required` | 400 | `idempotency_key` is missing or blank. |
| `idempotency_key_too_long` | 400 | `idempotency_key` exceeds 160 characters. |
| `invalid_idempotency_key` | 400 | `idempotency_key` contains control characters. |
| `idempotency_conflict` | 409 | Idempotency key conflicts with another purchase intent payload. |
| `intent_not_reusable` | 409 | Purchase intent is consumed, failed, expired, or cancelled. |
| `unsupported_product_type` | 400 | `product_type` is not `subscription`, `workspace_slot`, or `ai_refill`. |
| `unsupported_product` | 404 | `product_code` does not match a canonical catalog entry. |
| `product_unavailable` | 400 | Product is disabled or in maintenance. |
| `sales_contact_required` | 400 | Product requires contacting sales. |
| `product_price_unavailable` | 503 | Price not available for the requested product and currency. |
| `workspace_required` | 400 | `workspace_id` is required for this product type. |
| `workspace_id_required` | 400 | `workspace_id` is required but was not provided. |
| `not_found` | 404 | Workspace not found or caller is not an owner/admin. |

### Error Response Shape

```json
{
  "detail": {
    "code": "idempotency_conflict",
    "message": "Idempotency key conflicts with another checkout payload.",
    "meta": {}
  }
}
```

---

## GET /purchase-intents/{intent_id}

Returns the current durable billing state for one `PurchaseIntent`.

### Frontend intent

Call this route after creating a purchase intent or checkout session when the UI needs to inspect the current billing state before or after redirecting the user. Use it to show whether the intent is pending, has a checkout session, has been paid, failed, expired, cancelled, or consumed.

This route does not create checkout, charge payment, fulfill entitlement, or mutate billing state.

### Authentication

Bearer token required.

The caller must be one of:

- the original `PurchaseIntent` actor, or
- a workspace owner/admin for a workspace-scoped `PurchaseIntent`.

If the caller is the actor and the intent is user-scoped, no workspace admin check is required. If the intent is workspace-scoped, the caller must also be a workspace owner/admin even when they are the actor.

If the caller is not the actor and the intent is user-scoped, the route returns `404` without revealing that the intent exists.

### Request

Path parameter: `intent_id`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `intent_id` | UUID | Yes | Valid UUID | Durable purchase intent id returned by `POST /purchase-intents` or checkout creation. |

No request body.

### Response

Status: `200`

The response is a minimized reconciliation record. It intentionally excludes raw `meta`, raw `idempotency_key`, `billing_account_id`, and `actor_user_id` so the read contract stays stable and does not expose operational metadata by default.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "product_type": "subscription",
  "product_code": "team",
  "expected_amount_minor": 3900,
  "currency": "USD",
  "status": "checkout_created",
  "paid_at": null,
  "created_at": "2026-06-20T00:00:00Z",
  "updated_at": "2026-06-20T00:05:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal purchase intent id. |
| `workspace_id` | UUID or null | Workspace scope, if any. |
| `product_type` | string | `subscription`, `workspace_slot`, or `ai_refill`. |
| `product_code` | string | Resolved plan/product code, for example `team` or `extra_workspace_slot`. |
| `expected_amount_minor` | integer | Server-side expected amount in minor currency units. |
| `currency` | string | `USD` or `NGN`. |
| `status` | string | Current lifecycle status: `pending`, `checkout_created`, `checkout_failed`, `consumed`, `cancelled`, `expired`, or `failed`. |
| `paid_at` | string or null | Payment timestamp, if the intent has been fulfilled and paid. |
| `created_at` | string | Intent creation timestamp. |
| `updated_at` | string | Last update timestamp. |

### Backend behavior

- Resolves `intent_id` as a UUID at the request boundary.
- Looks up the `PurchaseIntent` by UUID.
- Fails closed when the intent is missing or not visible to the caller.
- Allows the intent actor to read the intent.
- Requires workspace owner/admin access for workspace-scoped intents, including when the caller is the actor.
- Allows workspace owners/admins to read workspace-scoped intents created by other workspace members.
- Hides user-scoped intents created by other actors with `404 purchase_intent_not_found`.
- Logs `purchase_intent_read` with request id, user id, workspace id, and intent id.
- Does not return raw `meta` or raw `idempotency_key`.
- Does not call Flutterwave or any other payment provider.
- Does not mutate the purchase intent, checkout intent, invoice, payment, or entitlement state.

### Frontend behavior

- Use `status` to decide what the billing UI should show.
- Treat `pending` as not yet checked out.
- Treat `checkout_created` as checkout-ready or checkout-in-progress.
- Treat `consumed` as fulfilled.
- Treat `failed`, `expired`, or `cancelled` as terminal states that should not be reused.
- Store `id` for reconciliation, but do not treat this route as a payment provider status source by itself.
- If the frontend needs provider transaction details, use the dedicated payments/invoices routes with workspace admin authorization.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Purchase intent found and visible to caller. |
| `401` | Missing or invalid bearer token. |
| `404` | Intent not found, hidden because caller is not the actor, or hidden because the user-scoped intent belongs to another actor. |
| `422` | FastAPI path validation failure, such as an invalid UUID. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "error": "Purchase intent not found.",
  "code": "purchase_intent_not_found",
  "detail": {
    "code": "purchase_intent_not_found",
    "message": "Purchase intent not found.",
    "meta": {}
  },
  "request_id": "0f5f7f5c-5f7d-4a9d-9b0f-1f7f5f7f5f7f"
}
```

---

> Template:

## GET /workspace/{workspace_id}/purchase-intents

Returns the authenticated caller's recent purchase intents for one workspace.

### Frontend intent

Call this route when the billing UI needs to show the current user's recent purchase attempts, checkout recovery state, or failed payment history for a workspace they administer. This endpoint is for the caller's own billing activity only; it does not return purchase intents created by other workspace members.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Active workspace the caller can administer | The workspace whose caller-scoped purchase intents are returned. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | `1..100`, defaults to `50` | Maximum number of recent intents to return. |

No request body.

### Response

Status: `200`

The response is a list of `PurchaseIntentResponse` entries ordered newest first by `created_at`, then by `id` for deterministic ordering. Each entry exposes only reconciliation-safe billing state.

```json
[
  {
    "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "workspace_id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "product_type": "subscription",
    "product_code": "team",
    "expected_amount_minor": 3900,
    "currency": "USD",
    "status": "checkout_created",
    "paid_at": null,
    "created_at": "2026-06-20T12:00:00+00:00",
    "updated_at": "2026-06-20T12:01:00+00:00"
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Purchase intent id. |
| `workspace_id` | UUID or null | Workspace id associated with the intent. |
| `product_type` | string | Resolved product family, for example `subscription`, `workspace_slot`, or `ai_refill`. |
| `product_code` | string | Resolved product or plan code. |
| `expected_amount_minor` | integer | Expected amount in minor currency units. |
| `currency` | string | `USD` or `NGN`. |
| `status` | string | Current durable intent status. |
| `paid_at` | string or null | Payment timestamp when known. |
| `created_at` | string | Intent creation timestamp. |
| `updated_at` | string | Last intent update timestamp. |

### Backend behavior

- Validates `workspace_id` is a UUID.
- Requires bearer authentication.
- Requires caller to be an owner/admin of the target workspace.
- Filters purchase intents by both `workspace_id` and the authenticated caller id.
- Orders results newest first by `created_at`, then by `id`.
- Bounds `limit` to `1..100`; defaults to `50`.
- Does not return idempotency keys, metadata, billing account ids, payment instrument data, provider transaction ids, or checkout URLs.
- Rate-limited to 30 requests per minute per identity/key.

### Frontend behavior

- Use this route to render caller-specific billing history and recovery options.
- Do not treat the list as workspace-wide billing activity.
- Use `purchase_intent_id` only as a reconciliation handle; do not retry closed or terminal intents.
- If the response is empty, render an empty state rather than assuming the workspace is not billable.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Caller's recent purchase intents returned. |
| `401` | Authentication missing or invalid. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `422` | `limit` is outside the allowed range. |
| `429` | Rate limit exceeded. |
| `400` | A workspace id is required. |

### Error Response Shape

```json
{
  "detail": {
    "code": "not_found",
    "message": "Not found.",
    "meta": {}
  }
}
```

---

## POST /payment-instruments

Creates or reuses a tokenized payment instrument for the authenticated caller. The route accepts only provider-supplied references such as a card fingerprint or provider session id; it rejects raw card numbers, nested metadata, unknown metadata keys, oversized metadata values, and unsafe idempotency keys.

### Frontend intent

Call this route when the billing UI needs to register a provider-verified payment method after the provider has returned a tokenized fingerprint/session reference. The frontend should retry with the same `idempotency_key` and the same payload if the request fails after the server commits state but before the response is received.

### Authentication

Bearer token required. The caller must be an interactive `access_token` user; share-link and API-key principals are rejected with `403`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string | No | 1-160 nonblank chars; no control characters | Omitting it returns `idempotency_key_required`. Stable retry key for the same instrument payload. |
| `provider` | string | No | Must be `flutterwave` | Defaults to `flutterwave`. |
| `provider_card_fingerprint` | string or null | No | 16-160 alphanumeric chars; raw card numbers rejected | One of this or `provider_session_id` is required. Provider-issued card fingerprint, not a PAN. |
| `provider_session_id` | string or null | No | 1-160 nonblank chars; no control characters | One of this or `provider_card_fingerprint` is required. Provider session reference for non-card instruments. |
| `fingerprint_quality` | string or null | No | `strong` or `weak` | Weak fingerprints are stored as `requires_review`. |
| `instrument_type` | string or null | No | `card`, `bank`, `wallet`, or `provider_customer` | Defaults to `card`. |
| `brand` | string or null | No | Max 40 chars | Card brand such as `visa`. |
| `issuer` | string or null | No | Max 80 chars | Issuer or bank name. |
| `country` | string or null | No | ISO 3166-1 alpha-2 code | Stored uppercase. |
| `first6_hash` | string or null | No | 64-character hex hash | Hash of the BIN prefix; raw BIN is not stored here. |
| `last4` | string or null | No | Exactly 4 digits | Last four digits when provider supplies them. |
| `exp_month` | integer or null | No | 1-12 | Card expiry month. |
| `exp_year` | integer or null | No | 2000-2100 | Card expiry year. |
| `meta` | object | No | Max 16 keys; scalar values only | Allowed keys are `provider_payment_method_id`, `provider_session_id`, and `provider_event_id`. String values must be 256 chars or fewer. |

```json
{
  "idempotency_key": "payment-instrument:2026-06-21T20:41:00Z",
  "provider": "flutterwave",
  "provider_card_fingerprint": "flutterwavefingerprint123",
  "provider_session_id": "flutterwave-session-123",
  "fingerprint_quality": "strong",
  "instrument_type": "card",
  "brand": "visa",
  "issuer": "test-bank",
  "country": "US",
  "first6_hash": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "last4": "1111",
  "exp_month": 12,
  "exp_year": 2030,
  "meta": {
    "provider_payment_method_id": "pm_123",
    "provider_event_id": "event_123"
  }
}
```

### Response

Status: `201`

The response returns the durable internal instrument id and reconciliation-safe metadata. It intentionally omits raw provider tokens, internal fingerprint metadata, and any unapproved metadata keys.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "provider": "flutterwave",
  "fingerprint_quality": "strong",
  "instrument_type": "card",
  "brand": "visa",
  "issuer": "test-bank",
  "country": "US",
  "last4": "1111",
  "exp_month": 12,
  "exp_year": 2030,
  "risk_status": "unreviewed",
  "created_at": "2026-06-21T20:41:00+00:00",
  "meta": {
    "provider_payment_method_id": "pm_123",
    "provider_session_id": "flutterwave-session-123",
    "provider_event_id": "event_123"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal payment instrument id. |
| `provider` | string | Provider name. |
| `fingerprint_quality` | string or null | Provider fingerprint quality, if known. |
| `instrument_type` | string or null | Resolved instrument type. |
| `brand` | string or null | Card brand, if known. |
| `issuer` | string or null | Issuer, if known. |
| `country` | string or null | ISO country code, if known. |
| `last4` | string or null | Last four digits, if known. |
| `exp_month` | integer or null | Expiry month, if known. |
| `exp_year` | integer or null | Expiry year, if known. |
| `risk_status` | string | `unreviewed` or `requires_review`. |
| `created_at` | string | Creation timestamp. |
| `meta` | object | Always `provider_payment_method_id`, `provider_session_id`, `provider_event_id`, each a string or `null`. No other key is ever returned. |

### Backend behavior

- Requires an interactive bearer token and rejects share-link/API-key principals before any mutation.
- Rejects unsafe payloads at the API boundary: unknown top-level fields, unknown `meta` keys, nested `meta` values, oversized `meta` strings, raw card numbers, invalid fingerprints, and unsafe idempotency keys.
- Creates or reuses a `PaymentInstrument` using `(owner_user_id, provider, idempotency_key)`.
- Reuses an existing idempotent instrument only when the canonical payload matches the stored instrument.
- Prevents storing a provider fingerprint that already belongs to another user.
- Stores internal fingerprint metadata separately from approved provider references and filters it from responses.
- Commits the payment instrument before returning it.
- Rate-limited to 10 requests per minute per identity/key.
- Records a billing audit event for successful creation.

### Frontend behavior

- Generate a stable `idempotency_key` for each payment-instrument creation attempt.
- Retry with the same `idempotency_key` and identical payload if the request fails after the server may have committed the instrument.
- Do not send raw card numbers, provider card tokens, nested metadata, or unknown metadata keys.
- Treat `risk_status == "requires_review"` as a signal that the instrument may require additional review before payment use.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Payment instrument created or idempotently reused. |
| `400` | Invalid provider reference, fingerprint, idempotency key, or metadata. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not an interactive authenticated user. |
| `409` | Provider fingerprint belongs to another user, fingerprint payload mismatch, or idempotency key conflicts with a different payload. |
| `422` | FastAPI validation error. |
| `429` | Rate limit exceeded. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `idempotency_key_required` | 400 | `idempotency_key` is missing or blank. |
| `idempotency_key_too_long` | 400 | `idempotency_key` exceeds 160 characters. |
| `invalid_idempotency_key` | 400 | `idempotency_key` contains control characters. |
| `idempotency_conflict` | 409 | Idempotency key conflicts with another payment instrument payload. |
| `payment_instrument_access_denied` | 403 | Caller is not an interactive `access_token` user (e.g. share-link or API-key principal). |
| `card_fingerprint_owner_conflict` | 409 | Provider card fingerprint already belongs to another user. |
| `card_fingerprint_payload_conflict` | 409 | Provider card fingerprint already exists with a different payload. |

### Error Response Shape

```json
{
  "detail": {
    "code": "idempotency_conflict",
    "message": "Idempotency key conflicts with another payment instrument.",
    "meta": {}
  }
}
```

## GET /payment-instruments

Returns all payment instruments owned by the authenticated user.

### Frontend intent

Call this route to display the user's stored payment methods (cards, bank accounts, wallets) in the billing settings UI. The user can then select an instrument for checkout, update their default payment method, or delete saved instruments. Use pagination parameters to efficiently render large lists.

### Authentication

Bearer token required. The caller must be an interactive `access_token` user; share-link and API-key principals are rejected with `403`.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | 1-100, default 20 | Maximum number of instruments to return. |
| `offset` | integer | No | ≥0, default 0 | Number of instruments to skip. |

### Response

Status: `200`

Returns a paginated list of the user's payment instruments, ordered by creation date (newest first).

```json
[
  {
    "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "provider": "flutterwave",
    "fingerprint_quality": "strong",
    "instrument_type": "card",
    "brand": "visa",
    "issuer": "test-bank",
    "country": "US",
    "last4": "1111",
    "exp_month": 12,
    "exp_year": 2030,
    "risk_status": "unreviewed",
    "created_at": "2026-06-21T20:41:00+00:00",
    "meta": {
      "provider_payment_method_id": "pm_123",
      "provider_session_id": "flutterwave-session-123"
    }
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal payment instrument id. |
| `provider` | string | Provider name. |
| `fingerprint_quality` | string or null | `strong` or `weak`. |
| `instrument_type` | string or null | `card`, `bank`, `wallet`, or `provider_customer`. |
| `brand` | string or null | Card brand, if known. |
| `issuer` | string or null | Issuer, if known. |
| `country` | string or null | ISO country code, if known. |
| `last4` | string or null | Last four digits, if known. |
| `exp_month` | integer or null | Expiry month, if known. |
| `exp_year` | integer or null | Expiry year, if known. |
| `risk_status` | string | `unreviewed`, `approved`, `blocked`, or `requires_review`. |
| `created_at` | string | Creation timestamp. |
| `meta` | object | Always `provider_payment_method_id`, `provider_session_id`, `provider_event_id`, each a string or `null`. No other key is ever returned. |

### Backend behavior

- Requires an interactive bearer token and rejects share-link/API-key principals.
- Scopes results to `owner_user_id == current_user.id`.
- Returns instruments ordered by `created_at` DESC (newest first).
- Applies pagination via `limit` (default 20, max 100) and `offset` (default 0).
- Rate-limited to 10 requests per minute per identity/key.
- Logs `instrument_count` for observability.

### Frontend behavior

- Use `limit` and `offset` for pagination when rendering large lists.
- Do not expose `risk_status == "blocked"` instruments in payment flows.
- Handle `risk_status == "requires_review"` as instruments that may need additional verification.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Payment instruments returned successfully. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not an interactive authenticated user. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "error": "Authorization header missing.",
  "code": "AUTHORIZATION_MISSING",
  "detail": {
    "code": "AUTHORIZATION_MISSING",
    "message": "Authorization header missing."
  },
  "request_id": "6c1f..."
}
```

---

## GET /payment-instruments/{instrument_id}

Returns a single payment instrument by ID.

### Frontend intent

Call this route to retrieve details for a specific payment instrument, typically when the user selects one for editing, deletion confirmation, or as their default payment method. Verify ownership before displaying instrument details.

### Authentication

Bearer token required. The caller must be an interactive `access_token` user; share-link and API-key principals are rejected with `403`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `instrument_id` | UUID | Yes | Valid UUID | The payment instrument ID. |

### Response

Status: `200`

Returns the payment instrument if it exists and is owned by the authenticated user.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "provider": "flutterwave",
  "fingerprint_quality": "strong",
  "instrument_type": "card",
  "brand": "visa",
  "issuer": "test-bank",
  "country": "US",
  "last4": "1111",
  "exp_month": 12,
  "exp_year": 2030,
  "risk_status": "unreviewed",
  "created_at": "2026-06-21T20:41:00+00:00",
  "meta": {
    "provider_payment_method_id": "pm_123",
    "provider_session_id": "flutterwave-session-123"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| (same as list response) | | |

### Backend behavior

- Requires an interactive bearer token and rejects share-link/API-key principals.
- Uses a single atomic query that checks both instrument ID and `owner_user_id` to prevent timing-based user enumeration attacks.
- Returns `404` for both non-existent instruments and instruments owned by other users (same response to avoid leaking existence).
- Rate-limited to 10 requests per minute per identity/key.
- Logs `instrument_id` for audit trail.

### Frontend behavior

- Display instrument details (brand, last4, expiry) in payment method management UI.
- Treat `risk_status == "blocked"` as unusable instruments.
- Do not assume 404 means the instrument doesn't exist — it could be unauthorized access.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Payment instrument returned successfully. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not an interactive authenticated user. |
| `404` | Instrument not found or not owned by caller. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "payment_instrument_not_found",
    "message": "Payment instrument not found.",
    "meta": {}
  }
}
```

---

## DELETE /payment-instruments/{instrument_id}

Permanently removes a payment instrument from the authenticated user's account.

### Frontend intent

Call this route when the user explicitly requests deletion of a saved payment method (card, bank account, wallet) from their billing settings. The frontend should confirm the deletion with the user before calling this endpoint and refresh the payment instruments list afterward.

### Authentication

Bearer token required. The caller must be an interactive `access_token` user; share-link and API-key principals are rejected with `403`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `instrument_id` | UUID | Yes | Valid UUID | The payment instrument ID to delete. |

### Response

Status: `204`

No response body. The deletion was successful.

### Backend behavior

- Requires an interactive bearer token and rejects share-link/API-key principals.
- Verifies ownership via `owner_user_id == current_user.id`.
- **Rejects deletion** if the instrument has any payment history (payments that used this instrument).
- **Rejects deletion** if the instrument is attached to an active subscription (`active`, `past_due`, or `grace_period` status).
- Permanently removes the record from the database.
- Rate-limited to 10 requests per minute per identity/key.
- Logs `instrument_brand`, `instrument_last4`, and `instrument_type` for audit trail.

### Frontend behavior

- Confirm deletion with the user before sending the request.
- On success (204), remove the instrument from the local state and refresh the payment methods list.
- On 409 (instrument has payment history or active subscription), display an error explaining why deletion is not allowed.
- Do not attempt to delete the same instrument twice.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Payment instrument deleted successfully. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not an interactive authenticated user. |
| `404` | Instrument not found or not owned by caller. |
| `409` | Instrument has payment history or is attached to an active subscription. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "instrument_has_payment_history",
    "message": "Cannot delete payment instrument with existing payment history (3 payments).",
    "meta": {}
  }
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `payment_instrument_not_found` | 404 | Instrument not found or not owned by caller. |
| `instrument_has_payment_history` | 409 | Instrument was used in one or more payments. |
| `instrument_in_use` | 409 | Instrument is attached to an active subscription. |

---

## GET /workspace/{workspace_id}/payments

Returns all payment transactions for a workspace.

### Frontend intent

Call this route to display the workspace's payment history in the billing admin UI. This includes checkout completions, refunds, disputes, and failed payments. Use pagination parameters to efficiently render large histories.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace to list payments for. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | 1-100, default 20 | Maximum number of payments to return. |
| `offset` | integer | No | ≥0, default 0 | Number of payments to skip. |

### Response

Status: `200`

Returns a paginated list of payments for the workspace, ordered by creation date (newest first).

```json
[
  {
    "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "purchase_intent_id": "8e90a1b2-c3d4-5e6f-7a8b-9c0d1e2f3a4b",
    "checkout_intent_id": "4b5c6d7e-8f9a-0b1c-2d3e-4f5a6b7c8d9e",
    "invoice_id": "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
    "provider": "flutterwave",
    "provider_transaction_id": "FLW-TXN-123456",
    "amount_minor": 3900,
    "currency": "USD",
    "status": "successful",
    "paid_at": "2026-06-21T20:45:00+00:00",
    "created_at": "2026-06-21T20:44:00+00:00",
    "meta": {}
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal payment id. |
| `purchase_intent_id` | UUID or null | Associated purchase intent. |
| `checkout_intent_id` | UUID or null | Associated checkout session. |
| `invoice_id` | UUID or null | Associated invoice. |
| `provider` | string | Payment provider name. |
| `provider_transaction_id` | string or null | Provider's transaction reference. |
| `amount_minor` | integer | Amount in minor currency units. |
| `currency` | string | `USD` or `NGN`. |
| `status` | string | `pending`, `successful`, `failed`, `refunded`, `partially_refunded`, or `disputed`. |
| `paid_at` | string or null | Timestamp when payment succeeded. |
| `created_at` | string | Record creation timestamp. |
| `meta` | object | Always `provider`, `provider_transaction_id`, `webhook_event_id`, each a string or `null`. No other key is ever returned. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Uses a single JOIN query that combines authorization with data fetching (no N+1 pattern).
- Returns payments ordered by `created_at` DESC (newest first).
- Applies pagination via `limit` (default 20, max 100) and `offset` (default 0).
- Rate-limited to 10 requests per minute per identity/key.
- Logs `payment_count` for observability.

### Frontend behavior

- Use `limit` and `offset` for pagination when rendering large payment histories.
- Display appropriate UI states for each `status`:
  - `pending` — show as processing/in-progress
  - `successful` — show as completed
  - `failed` — show as failed with any available error message
  - `refunded` — show as refunded
  - `disputed` — show as disputed/under review

### Status Codes

| Code | When |
| --- | --- |
| `200` | Payments returned successfully. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "not_found",
    "message": "Not found.",
    "meta": {}
  }
}
```

---

## GET /workspace/{workspace_id}/payments/{payment_id}

Returns a single payment transaction by ID.

### Frontend intent

Call this route to retrieve details for a specific payment, typically when the user clicks on a payment in the history to view full details, refund status, or dispute information.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace containing the payment. |
| `payment_id` | UUID | Yes | Valid UUID | The payment ID. |

### Response

Status: `200`

Returns the payment if it exists and belongs to the specified workspace.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "purchase_intent_id": "8e90a1b2-c3d4-5e6f-7a8b-9c0d1e2f3a4b",
  "checkout_intent_id": "4b5c6d7e-8f9a-0b1c-2d3e-4f5a6b7c8d9e",
  "invoice_id": "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
  "provider": "flutterwave",
  "provider_transaction_id": "FLW-TXN-123456",
  "amount_minor": 3900,
  "currency": "USD",
  "status": "successful",
  "paid_at": "2026-06-21T20:45:00+00:00",
  "created_at": "2026-06-21T20:44:00+00:00",
  "meta": {}
}
```

| Field | Type | Notes |
| --- | --- | --- |
| (same as list response) | | |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Uses a single JOIN query that verifies workspace membership atomically (no materialization of all workspace purchase intents into memory).
- Returns `404` for payments not found or not belonging to the specified workspace.
- Rate-limited to 10 requests per minute per identity/key.

### Frontend behavior

- Display full payment details including provider transaction ID for customer support inquiries.
- Show `failure_code` and `failure_message` from `meta` if the payment failed.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Payment returned successfully. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "payment_not_found",
    "message": "Payment not found.",
    "meta": {}
  }
}
```

---

## GET /workspace/{workspace_id}/billing-account

Returns the legal/tax billing profile (legal name, tax ID, VAT number, address) for a workspace's billing account.

### Frontend intent

Call this route to render a workspace's billing/invoice settings page — legal entity name, address, tax ID, and VAT number used on generated invoices. Distinct from `GET /billing/me/{workspace_id}` (plan/tier) and `GET /workspace/{workspace_id}/subscription` (subscription lifecycle) — this is purely the legal-identity profile.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`. Non-admins and non-members both receive `404` (not `403`) to prevent workspace enumeration.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose billing profile to retrieve. |

### Response

Status: `200`

```json
{
  "id": "3f2b1a10-...",
  "workspace_id": "a1b2c3d4-...",
  "owner_user_id": "e5f6a7b8-...",
  "billing_email": "billing@acme.com",
  "status": "active",
  "legal_name": "Acme Inc",
  "tax_id": "TIN-12345",
  "vat_number": null,
  "address_line1": "1 Main St",
  "address_line2": null,
  "city": "Lagos",
  "state": "LA",
  "postal_code": "100001",
  "country": "NG",
  "created_at": "2026-07-08T00:00:00Z",
  "updated_at": "2026-07-08T00:00:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Billing account id. |
| `workspace_id` | UUID or null | Always matches the request path for this route. |
| `owner_user_id` | UUID or null | User who created/owns the billing account. |
| `billing_email` | string or null | Contact email for billing notices. |
| `status` | string | One of `active`, `disabled`, `archived`. |
| `legal_name` | string or null | Legal entity name printed on generated invoices. `null` until set. |
| `tax_id` | string or null | Tax identification number. `null` until set. |
| `vat_number` | string or null | VAT registration number. `null` until set. |
| `address_line1` | string or null | Street address line 1. `null` until set. |
| `address_line2` | string or null | Street address line 2. `null` until set. |
| `city` | string or null | `null` until set. |
| `state` | string or null | `null` until set. |
| `postal_code` | string or null | `null` until set. |
| `country` | string or null | 2-letter ISO country code, uppercase. `null` until set. |
| `created_at` / `updated_at` | ISO 8601 UTC | — |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Does **not** auto-create a billing account — returns `404` `billing_account_not_found` if none exists yet for this workspace (e.g. no purchase has ever been made). Use `PATCH` to create-and-set in one call.
- `legal_name`, `address_line1`, and `country` are the fields required before an invoice PDF can be generated (see `GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf`) — if any are `null`, PDF generation will fail with `billing_profile_incomplete` until this profile is completed via `PATCH`.

### Frontend behavior

- Treat all profile fields as optional/nullable until the workspace admin fills them in via `PATCH`.
- If `404 billing_account_not_found`, show an empty billing-profile form rather than an error state — the workspace simply hasn't set one up yet.
- Prompt the user to complete `legal_name`/`address_line1`/`country` if any are `null`, since PDF generation requires them.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Billing profile returned. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found, caller is not an owner/admin, or no billing account exists yet for this workspace. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "billing_account_not_found",
    "message": "No billing account found for this workspace.",
    "meta": {}
  }
}
```

---

## PATCH /workspace/{workspace_id}/billing-account

Updates the legal/tax billing profile for a workspace's billing account. Creates the billing account if it does not exist yet.

### Frontend intent

Call this route from the billing/invoice settings page to save legal name, address, tax ID, and VAT number. Only send the fields the user actually changed — omitted fields are left untouched, not cleared.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`. Non-admins and non-members both receive `404` (not `403`).

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose billing profile to update. |

Body: `application/json`. All fields optional — **only fields present in the body are changed**; omitted fields keep their current value.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `billing_email` | string | No | Max 255 chars | — |
| `legal_name` | string | No | Max 255 chars | — |
| `tax_id` | string | No | Max 64 chars | — |
| `vat_number` | string | No | Max 64 chars | — |
| `address_line1` | string | No | Max 255 chars | — |
| `address_line2` | string | No | Max 255 chars | — |
| `city` | string | No | Max 120 chars | — |
| `state` | string | No | Max 120 chars | — |
| `postal_code` | string | No | Max 32 chars | — |
| `country` | string | No | Exactly 2 alphabetic chars | Normalized to uppercase server-side. Non-alphabetic or wrong-length values fail `422`. |

```json
{
  "legal_name": "Acme Inc",
  "address_line1": "1 Main St",
  "city": "Lagos",
  "country": "ng"
}
```

### Response

Status: `200`

Same shape as `GET /workspace/{workspace_id}/billing-account` — the full billing account record after the patch is applied.

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Creates the billing account row if one does not exist yet for this workspace (unlike the `GET` route, which 404s in that case).
- Partial update semantics: fields not present in the request body are left unchanged. To clear the intent, this route does not support explicit-null-to-clear — send an empty string if you need to blank a field (server-side validation still applies to length/format).
- `country` is uppercased and validated as exactly 2 alphabetic characters.

### Frontend behavior

- Send only the fields the user edited in the form — do not resend the full profile on every save if unnecessary field lengths could trip validation on unrelated fields.
- Re-render the billing profile from the response (not from local form state) after a successful save.
- On `422`, map validation errors back to the specific form field named in the error detail.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Billing profile updated (or created) successfully. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `422` | A field failed validation (e.g. `country` not a 2-letter code). |
| `429` | Rate limit exceeded. |
| `400` | Only the account owner can change the billing account. |

### Error Response Shape

```json
{
  "detail": {
    "code": "not_found",
    "message": "Not found.",
    "meta": {}
  }
}
```

---

## GET /billing-account

Returns the legal/tax billing profile for the current user's personal (non-workspace) billing account.

### Frontend intent

Call this route to render the personal billing/invoice settings page — used for purchases billed directly to the user rather than through a workspace (e.g. workspace-slot purchases). Mirrors `GET /workspace/{workspace_id}/billing-account` but scoped to the caller's own account with no workspace context.

### Authentication

Bearer token required. No workspace role check — the caller can only ever see their own personal billing account.

### Request

No path parameters, no body.

### Response

Status: `200`

Same shape as `GET /workspace/{workspace_id}/billing-account`, except `workspace_id` is always `null`.

### Backend behavior

- Looks up the billing account by `owner_user_id` where `workspace_id IS NULL`.
- Does **not** auto-create — returns `404` `billing_account_not_found` if the user has never made a personal (non-workspace) purchase.
- Same PDF-generation-prerequisite fields (`legal_name`, `address_line1`, `country`) apply as the workspace variant.

### Frontend behavior

- If `404 billing_account_not_found`, show an empty billing-profile form.
- Prompt the user to complete `legal_name`/`address_line1`/`country` if any are `null`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Billing profile returned. |
| `401` | Missing or invalid bearer token. |
| `404` | No personal billing account exists yet for the caller. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "billing_account_not_found",
    "message": "No personal billing account found.",
    "meta": {}
  }
}
```

---

## PATCH /billing-account

Updates the legal/tax billing profile for the current user's personal (non-workspace) billing account. Creates the billing account if it does not exist yet.

### Frontend intent

Call this route from the personal billing settings page to save legal name, address, tax ID, and VAT number for purchases billed directly to the user.

### Authentication

Bearer token required. No workspace role check — scoped to the caller's own account.

### Request

No path parameters.

Body: `application/json`. Same fields as `PATCH /workspace/{workspace_id}/billing-account` — all optional, only fields present in the body are changed.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `billing_email` | string | No | Max 255 chars | — |
| `legal_name` | string | No | Max 255 chars | — |
| `tax_id` | string | No | Max 64 chars | — |
| `vat_number` | string | No | Max 64 chars | — |
| `address_line1` | string | No | Max 255 chars | — |
| `address_line2` | string | No | Max 255 chars | — |
| `city` | string | No | Max 120 chars | — |
| `state` | string | No | Max 120 chars | — |
| `postal_code` | string | No | Max 32 chars | — |
| `country` | string | No | Exactly 2 alphabetic chars | Normalized to uppercase server-side. |

### Response

Status: `200`

Same shape as `GET /billing-account` — the full billing account record after the patch is applied.

### Backend behavior

- Creates the personal billing account row if one does not exist yet.
- Same partial-update semantics as the workspace variant.

### Frontend behavior

- Same as `PATCH /workspace/{workspace_id}/billing-account`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Billing profile updated (or created) successfully. |
| `401` | Missing or invalid bearer token. |
| `422` | A field failed validation. |
| `429` | Rate limit exceeded. |
| `400` | Only the account owner can change the billing account. |

### Error Response Shape

```json
{
  "detail": {
    "code": "validation_error",
    "message": "country must be a 2-letter ISO country code.",
    "meta": {}
  }
}
```

---

## GET /workspace/{workspace_id}/invoices

Returns all invoices for a workspace.

### Frontend intent

Call this route to display the workspace's billing invoices in the admin UI. This includes issued invoices, their amounts, payment status, and due dates. Use pagination parameters to efficiently render large histories.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace to list invoices for. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | 1-100, default 20 | Maximum number of invoices to return. |
| `offset` | integer | No | ≥0, default 0 | Number of invoices to skip. |

### Response

Status: `200`

Returns a paginated list of invoices for the workspace, ordered by creation date (newest first).

```json
[
  {
    "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
    "invoice_number": "INV-2026-0001",
    "billing_account_id": "8e90a1b2-c3d4-5e6f-7a8b-9c0d1e2f3a4b",
    "workspace_id": "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
    "subtotal_minor": 2500,
    "tax_minor": 250,
    "amount_minor": 2750,
    "amount_due_minor": 2750,
    "amount_paid_minor": 2750,
    "currency": "USD",
    "status": "paid",
    "issued_at": "2026-06-01T00:00:00+00:00",
    "due_at": "2026-06-15T00:00:00+00:00",
    "paid_at": "2026-06-05T14:30:00+00:00",
    "created_at": "2026-06-01T00:00:00+00:00",
    "pdf_url": "https://storage.example.com/invoices/inv-2026-0001.pdf",
    "product_type": "subscription",
    "plan_code": "team"
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal invoice id. |
| `invoice_number` | string | Human-readable invoice number. |
| `billing_account_id` | UUID or null | Associated billing account. |
| `workspace_id` | UUID or null | Associated workspace. |
| `subtotal_minor` | integer | Pre-tax subtotal in minor units. |
| `tax_minor` | integer | Tax amount in minor units. |
| `amount_minor` | integer | Total amount (subtotal + tax) in minor units. |
| `amount_due_minor` | integer | Outstanding amount due. |
| `amount_paid_minor` | integer | Amount already paid. |
| `currency` | string | `USD` or `NGN`. |
| `status` | string | `draft`, `open`, `paid`, `void`, or `uncollectible`. |
| `issued_at` | string or null | When invoice was issued. |
| `due_at` | string or null | Payment due date. |
| `paid_at` | string or null | When payment was received. |
| `created_at` | string | Record creation timestamp. |
| `pdf_url` | string or null | URL to download invoice PDF, if available. |
| `product_type` | string or null | One of `subscription`, `workspace_slot`, `ai_refill`. Use this to distinguish what the invoice was billed for. `null` if the invoice has no lines with a recorded product type (e.g. very old records). |
| `plan_code` | string or null | The specific product/plan code billed (e.g. `team`, `ai_refill_5000`). `null` if not applicable or not recorded. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Returns invoices ordered by `created_at` DESC (newest first).
- Applies pagination via `limit` (default 20, max 100) and `offset` (default 0).
- Rate-limited to 10 requests per minute per identity/key.
- Logs `invoice_count` for observability.
- `product_type`/`plan_code` are rolled up from the invoice's `InvoiceLine` rows (first non-null value found), not stored directly on the invoice.

### Frontend behavior

- Use `limit` and `offset` for pagination when rendering large invoice histories.
- Display `subtotal_minor`, `tax_minor`, and `amount_minor` for full financial breakdown.
- Show `issued_at` and `due_at` for payment deadline information.
- Use `pdf_url` to provide a download link if available (may be null).
- Use `product_type` to group or label invoices by what they were billed for (subscription vs. AI credit refill vs. workspace slot) rather than inferring it from `amount_minor` or `plan_code` alone.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Invoices returned successfully. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "not_found",
    "message": "Not found.",
    "meta": {}
  }
}
```

---

## GET /workspace/{workspace_id}/invoices/{invoice_id}

Returns a single invoice by ID.

### Frontend intent

Call this route to retrieve full details for a specific invoice, typically when the user clicks on an invoice to view details or download the PDF.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace containing the invoice. |
| `invoice_id` | UUID | Yes | Valid UUID | The invoice ID. |

### Response

Status: `200`

Returns the invoice if it exists and belongs to the specified workspace.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "invoice_number": "INV-2026-0001",
  "billing_account_id": "8e90a1b2-c3d4-5e6f-7a8b-9c0d1e2f3a4b",
  "workspace_id": "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d",
  "subtotal_minor": 2500,
  "tax_minor": 250,
  "amount_minor": 2750,
  "amount_due_minor": 0,
  "amount_paid_minor": 2750,
  "currency": "USD",
  "status": "paid",
  "issued_at": "2026-06-01T00:00:00+00:00",
  "due_at": "2026-06-15T00:00:00+00:00",
  "paid_at": "2026-06-05T14:30:00+00:00",
  "created_at": "2026-06-01T00:00:00+00:00",
  "pdf_url": "https://storage.example.com/invoices/inv-2026-0001.pdf",
  "product_type": "subscription",
  "plan_code": "team"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| (same as list response, including `product_type` and `plan_code`) | | |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Returns `404` for invoices not found or not belonging to the specified workspace.
- Rate-limited to 10 requests per minute per identity/key.

### Frontend behavior

- Display full invoice details with financial breakdown.
- Provide PDF download link if `pdf_url` is available.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Invoice returned successfully. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "invoice_not_found",
    "message": "Invoice not found.",
    "meta": {}
  }
}
```

---

## GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf

Returns the generated PDF for an invoice, generating it on-demand if it doesn't exist yet or has expired.

### Frontend intent

Call this route to get the download URL for an invoice PDF. Unlike a simple lookup, this route actively generates the PDF if needed — check `status` before assuming `pdf_url` is populated. If `status` is `pending`, poll this same route again after a short delay, or wait for the "invoice ready" email that's sent when a deferred generation completes.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace containing the invoice. |
| `invoice_id` | UUID | Yes | Valid UUID | The invoice ID. |

### Response

Status: `200`

```json
{
  "pdf_url": "https://storage.example.com/invoices/inv-2026-0001.pdf",
  "status": "ready",
  "invoice_pdf_id": "1753b797-e1b8-521b-b81f-5e21e38d7cf0"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `pdf_url` | string or null | Presigned download URL, valid for a limited time (1 hour). Populated **only** when `status` is `ready`. Re-request this route to get a fresh URL after it expires — do not cache it long-term. |
| `status` | string | One of `pending` (generating — check back or wait for email), `ready` (`pdf_url` is usable now), `failed` (generation failed; re-requesting this route retries). |
| `invoice_pdf_id` | UUID or null | Stable id of the generated PDF record. Same value across regenerations of the same invoice under the same billing outcome (e.g. after expiry-driven regeneration) — safe to use as a cache/dedupe key on the frontend. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Requires the workspace's billing profile (`legal_name`, `address_line1`, `country` — see `GET /workspace/{workspace_id}/billing-account`) to be complete; returns `400 billing_profile_incomplete` if not.
- Idempotent: if a PDF for this invoice already exists and was generated within the last 14 days, it is reused — no regeneration, no new storage cost. Past that window (or if generation previously failed), a fresh one is generated on this call.
- Generation is attempted synchronously with a short time budget. If it completes in time, `status` is `ready` and `pdf_url` is populated immediately in this same response. If it takes longer, this call returns `status: "pending"` right away — the render continues in the background and the account's billing contact is emailed a link once it completes.
- Concurrent requests for the same invoice's PDF converge on the same generation — a second caller never triggers a duplicate render while one is already in flight.
- Rate-limited (`RATE_LIMIT_BILLING_INVOICE_PDF`, default 10/minute per identity) as a backstop against repeated requests for distinct invoices — this is on top of, not instead of, the idempotent reuse above.

### Frontend behavior

- Branch on `status`, not just `pdf_url` presence: `ready` → show download/redirect; `pending` → show a "generating, we'll email you" state and optionally poll after a few seconds; `failed` → show a retry affordance (re-calling this route retries generation).
- Treat `pdf_url` as short-lived — fetch a fresh one via this route rather than storing/bookmarking the URL itself.
- If `400 billing_profile_incomplete`, prompt the user to complete the workspace billing profile (link to the billing-account settings page) rather than showing a generic error.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Request succeeded — check `status` in the body for generation state (`ready`/`pending`/`failed`). |
| `400` | `billing_profile_incomplete` — workspace billing profile is missing required fields. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found, caller is not an owner/admin, or invoice not found. |
| `429` | Rate limit exceeded. |
| `500` | `invoice_pdf_generation_failed` — an unexpected error occurred during rendering. |

### Error Response Shape

```json
{
  "detail": {
    "code": "billing_profile_incomplete",
    "message": "Complete your billing profile (legal name, address, country) before generating an invoice PDF.",
    "meta": { "missing_fields": ["legal_name", "country"] }
  }
}
```

---

## GET /workspace/{workspace_id}/subscription

Returns the active billing subscription for a workspace. When the workspace has no active subscription row (i.e. is on the `explorer` free tier), the response has `status="explorer"` and all other fields `null`, distinguishing it from a cancelled subscription whose row still exists.

### Frontend intent

Call this route when the UI needs to display the current subscription status — plan, billing period, whether cancellation is scheduled, and whether the subscription is in a grace period. For a simpler "what tier is this workspace?" check, use `GET /billing/me/{workspace_id}` which returns a flat `tier` field.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose subscription to retrieve. |

### Response

Status: `200`

Returns the subscription record. All fields may be `null` when the workspace has no active or historical subscription record.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "plan_code": "team",
  "status": "active",
  "current_period_start": "2026-06-01T00:00:00+00:00",
  "current_period_end": "2026-07-01T00:00:00+00:00",
  "grace_period_started_at": null,
  "grace_period_ends_at": null,
  "pending_plan_code": null,
  "cancel_at_period_end": false,
  "cancelled_at": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID or null | Internal subscription identifier. |
| `plan_code` | string or null | The billing plan, e.g. `team`, `business`. Null for explorer workspaces with no row. |
| `status` | string or null | `active`, `past_due`, `grace_period`, `cancelled`, `expired`. Null only when there is no subscription row at all. |
| `current_period_start` | ISO-8601 string or null | Start of the current billing period. |
| `current_period_end` | ISO-8601 string or null | End of the current billing period. |
| `grace_period_started_at` | ISO-8601 string or null | When the workspace entered a payment grace period. |
| `grace_period_ends_at` | ISO-8601 string or null | When the grace period expires. |
| `pending_plan_code` | string or null | Non-null when a scheduled upgrade or downgrade is pending. |
| `cancel_at_period_end` | boolean or null | `true` when cancellation is scheduled at period end. |
| `cancelled_at` | ISO-8601 string or null | When the subscription was cancelled, if applicable. |
| `tier` | string or null | Always `null` on this endpoint. Present only in the cancel response after an immediate cancellation. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Calls `get_active_subscription()` which queries `billing_subscriptions` where `status IN ('active', 'past_due', 'grace_period')`, ordered by `created_at DESC`, returning the most recent or `None` if no active row exists.
- `_subscription_response()` converts the row to the response schema, converting UUIDs to strings and datetime objects to ISO-8601 strings.
- Logs `subscription_read` billing event for observability.
- Rate-limited to 20 requests per minute per identity/key.

### Frontend behavior

- When `status="explorer"`, the workspace has no active subscription row and is on the free tier. Do not treat this as an error.
- Use `status` to distinguish active (`active`, `past_due`, `grace_period`) from cancelled/expired (a row may still exist but not be returned by this endpoint — use `GET /billing/me/{workspace_id}` for a complete picture).
- `cancel_at_period_end: true` signals that the subscription will cancel automatically at `current_period_end`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Subscription returned (`status="explorer"` for explorer-tier workspaces with no row). |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "not_found",
    "message": "Not found.",
    "meta": {}
  }
}
```

---

## POST /workspace/{workspace_id}/subscription/cancel

Cancels the active subscription for a workspace. Supports both immediate cancellation and end-of-period cancellation.

### Frontend intent

Call this route when the user requests cancellation from the billing settings UI. Pass `immediate: true` for an immediate revocation flow (with confirmation step). Pass `immediate: false` (the default) for a scheduled cancellation that takes effect at period end. Retrying a cancel request for an already-cancelled subscription returns `200` — the same subscription record — so network retries are safe without special-case handling.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose subscription to cancel. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `immediate` | boolean | No | Defaults to `false` | `false` = cancel at period end. `true` = cancel and revoke access immediately. |
| `reason` | string | No | Max 500 characters | Free-text cancellation reason, stored in subscription metadata. |
| `idempotency_key` | string or null | No | Max 160 chars | Stable key for idempotent retries. |
| `target_plan_code` | string or null | No | A plan code | Only upgrade and downgrade read it; they reject a missing value with `target_plan_code_required`. Ignored by cancel and resume. |

```json
{
  "immediate": false,
  "reason": "Too expensive for our team"
}
```

### Response

Status: `200`

Returns the updated subscription record. The `status` field will be `cancelled` in both the immediate and scheduled cases; `cancel_at_period_end` will be `false` for immediate and `true` for scheduled.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "plan_code": "team",
  "status": "cancelled",
  "current_period_start": "2026-06-01T00:00:00+00:00",
  "current_period_end": "2026-07-01T00:00:00+00:00",
  "grace_period_started_at": null,
  "grace_period_ends_at": null,
  "pending_plan_code": null,
  "cancel_at_period_end": false,
  "cancelled_at": "2026-06-24T10:00:00+00:00",
  "tier": "explorer"
}
```

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- **Idempotency**: if the subscription's `status` is already `"cancelled"`, returns `200` with the existing record instead of raising `404`. Client retries are safe.
- **Immediate cancellation** (`immediate: true`):
  - All writes (subscription status update, entitlement snapshot closure, workspace tier reset to `explorer`, auth version bump) are committed atomically inside a single `async with db.begin()` block — no transient window where the snapshot is closed but the tier is not yet `explorer`.
  - Any scheduled `pending_plan_code` (pending upgrade or downgrade) is cleared.
  - Logs `subscription_cancel_requested` billing event.
  - Sends an in-app and email notification to the workspace.
- **Scheduled cancellation** (`immediate: false`, the default):
  - Sets `cancel_at_period_end = True` and `cancelled_at = now`.
  - Any scheduled `pending_plan_code` is cleared.
  - The subscription remains active until `current_period_end`; no tier change occurs yet.
  - Logs `subscription_cancel_requested` billing event with `immediate: false`.
  - Sends a "cancellation scheduled" in-app and email notification.
- Rate-limited to 5 requests per minute per identity/key.

### Frontend behavior

- After a successful cancel, the frontend should refresh the subscription state by calling `GET /billing/workspace/{workspace_id}/subscription` to confirm the updated `status` and `cancel_at_period_end`.
- For immediate cancellation: the workspace tier is `explorer` immediately. Auth caches are invalidated server-side; the frontend should handle the potential redirect to a downgrade UX.
- For scheduled cancellation: display `current_period_end` to the user so they know when access will end.
- Safe to retry on network failure — the second response will be `200` with the already-cancelled subscription rather than `404`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Subscription cancelled (or was already cancelled — idempotent). |
| `400` | Invalid request body. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "subscription_not_found",
    "message": "No active subscription found.",
    "meta": {}
  }
}
```

---

## POST /workspace/{workspace_id}/subscription/resume

Reactivates a subscription that is in a dunning state (`past_due` or `grace_period`) back to `active`. The subscription must not be already cancelled.

### Frontend intent

Call this route when the user has resolved a failed payment and the billing UI confirms the subscription is in `past_due` or `grace_period` state. The resume clears the dunning state and restores active billing. Retrying a resume request for an already-active subscription returns `200` — the same subscription record — so network retries are safe without special-case handling.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose subscription to resume. |

Body: `application/json` (optional — an empty body is accepted)

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `idempotency_key` | string or null | No | Max 160 chars | Stable key for idempotent retries. |
| `immediate` | boolean | No | Defaults to `false` | Accepted by every subscription lifecycle route; only cancel acts on it. |
| `reason` | string | No | Max 500 chars | Free-text reason, stored in subscription metadata. |
| `target_plan_code` | string or null | No | A plan code | Only upgrade and downgrade read it; they reject a missing value with `target_plan_code_required`. Ignored by cancel and resume. |

```json
{}
```

or with idempotency key:

```json
{
  "idempotency_key": "resume:workspace-abc:2026-06-24T10:00:00Z"
}
```

### Response

Status: `200`

Returns the updated subscription record. `status` will be `"active"`.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "plan_code": "team",
  "status": "active",
  "current_period_start": "2026-06-01T00:00:00+00:00",
  "current_period_end": "2026-07-01T00:00:00+00:00",
  "grace_period_started_at": null,
  "grace_period_ends_at": null,
  "pending_plan_code": null,
  "cancel_at_period_end": false,
  "cancelled_at": null,
  "tier": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string or null | UUID of the subscription record. |
| `plan_code` | string or null | The plan the subscription is currently on. |
| `status` | string or null | `"active"`, `"past_due"`, `"grace_period"`, `"explorer"`. |
| `current_period_start` | ISO-8601 string or null | Billing period start. |
| `current_period_end` | ISO-8601 string or null | Billing period end. |
| `grace_period_started_at` | ISO-8601 string or null | Null after a successful resume. |
| `grace_period_ends_at` | ISO-8601 string or null | Null after a successful resume. |
| `pending_plan_code` | string or null | Always null on resume. |
| `cancel_at_period_end` | boolean or null | `false` after resume. |
| `cancelled_at` | ISO-8601 string or null | Null on resume (subscription was not cancelled). |
| `tier` | string or null | Always null on this endpoint. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Uses `SELECT FOR UPDATE` to serialise concurrent resume or downgrade calls on the same workspace.
- Calls `get_active_subscription()` which queries `billing_subscriptions` where `status IN ('active', 'past_due', 'grace_period')`, ordered by `created_at DESC`. The row is locked until the transaction commits.
- If the subscription is already `active` and not in a dunning state, returns `200` immediately without writing — idempotent no-op.
- If the subscription's `status` is `cancelled`, raises `409`.
- On success, sets `status = "active"`, clears `cancel_at_period_end`, `grace_period_started_at`, `grace_period_ends_at`, and stores `"last_dunning_state": "resumed"` in the subscription metadata.
- Logs `subscription_resume_requested` billing event with `changed: true/false`.
- Rate-limited to 5 requests per minute per identity/key.

### Frontend behavior

- After a successful resume, refresh the subscription state by calling `GET /billing/workspace/{workspace_id}/subscription`.
- The `grace_period_started_at` and `grace_period_ends_at` fields will be null in the response, confirming the dunning state is cleared.
- Safe to retry on network failure — the second response will be `200` with the already-active subscription rather than an error.
- If the subscription is `cancelled`, the response is `409` — the UI should direct the user to re-subscribe rather than resume.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Subscription resumed (or was already active — idempotent no-op). |
| `400` | Invalid request body. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `409` | Subscription is already cancelled and cannot be resumed. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "cancelled_subscription",
    "message": "Cancelled subscriptions cannot be resumed through this endpoint.",
    "meta": {}
  }
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `subscription_not_found` | 404 | No active subscription for this workspace. |
| `cancelled_subscription` | 409 | Subscription is cancelled. |
| `not_found` | 404 | Caller is not a workspace member or not an owner/admin. |

---

## POST /workspace/{workspace_id}/subscription/downgrade

Schedules a downgrade of the workspace's subscription to a lower plan tier. The change takes effect at the next billing period.

### Frontend intent

Call this route when the user selects a lower plan from the billing settings UI. The downgrade is scheduled for the end of the current billing period — the workspace retains its current plan until `current_period_end`. Pass `idempotency_key` to make retries safe. If a different downgrade or upgrade is already scheduled, this returns `409` — the UI should inform the user before allowing them to override it.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose subscription to downgrade. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_plan_code` | string | No | `team` or `business` | Required in practice. Must be strictly lower tier than the current plan. |
| `idempotency_key` | string or null | No | Max 160 chars | Stable key for idempotent retries. |
| `immediate` | boolean | No | Defaults to `false` | Accepted by every subscription lifecycle route; only cancel acts on it. |
| `reason` | string | No | Max 500 chars | Free-text reason, stored in subscription metadata. |

```json
{
  "target_plan_code": "team",
  "idempotency_key": "downgrade:workspace-abc:team:2026-06-24T10:00:00Z"
}
```

### Response

Status: `200`

Returns the updated subscription record with `pending_plan_code` set to the target plan.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "plan_code": "business",
  "status": "active",
  "current_period_start": "2026-06-01T00:00:00+00:00",
  "current_period_end": "2026-07-01T00:00:00+00:00",
  "grace_period_started_at": null,
  "grace_period_ends_at": null,
  "pending_plan_code": "team",
  "cancel_at_period_end": false,
  "cancelled_at": null,
  "tier": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | UUID of the subscription record. |
| `plan_code` | string | The **current** plan — unchanged until period end. |
| `status` | string | Remains `"active"`. |
| `pending_plan_code` | string or null | The **scheduled** plan. Present when a downgrade is pending. |
| `cancel_at_period_end` | boolean or null | `false` — downgrade does not cancel the subscription. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Uses `SELECT FOR UPDATE` to serialise concurrent lifecycle calls on the same workspace.
- Raises `404` if no active subscription exists.
- Raises `409` if the subscription is cancelled.
- **Directional validation**: the target plan must be strictly lower tier than the current plan. `business → team` is valid; `business → business` or `team → business` returns `400` with code `"not_a_downgrade"`. Tier ordering: `explorer < team < business < enterprise`.
- Raises `409` if a different plan change is already scheduled (e.g., an upgrade is pending). Resubmitting with the same `idempotency_key` returns `200` — idempotent retry.
- Raises `400` if `target_plan_code` is not one of the checkout-supported plans (`team`, `business`).
- Sets `pending_plan_code` to the target plan. No tier change occurs immediately.
- Sends an in-app and email notification: "Subscription downgrade scheduled".
- Logs `subscription_downgrade_requested` billing event with `changed`, `target_plan_code`, and `idempotency_key`.
- A periodic background task (`fulfill_pending_plan_transitions`, every 15 minutes) queries subscriptions where `pending_plan_code IS NOT NULL AND current_period_end <= now()` and transitions each to the target plan with `FOR UPDATE SKIP LOCKED`. Each transition rotates entitlement snapshots (`write_entitlement_snapshot` — the single writer of `workspace.billing_tier`, kept in sync as a byproduct rather than written directly), bumps auth cache, and dispatches a notification.
- A separate periodic task (`renew_due_subscriptions`, also every 15 minutes) handles the common case — a subscription staying on the same plan. It charges the workspace's linked payment instrument for subscriptions where `pending_plan_code IS NULL AND current_period_end <= now()` (mutually exclusive with the task above by that filter), advancing `current_period_end` by 30 days and issuing an invoice on success. A `past_due`/`grace_period` subscription is retried every cycle, not just left to decay: a successful charge on any cycle returns it to `active` and clears the dunning fields automatically, without the customer needing to call `POST /billing/workspace/{workspace_id}/subscription/resume` (that endpoint is for the case where the fix should apply immediately rather than waiting for the next sweep). A decline, or a subscription with no linked payment instrument, advances the dunning state instead (`active → past_due → grace_period → suspended`).
- Rate-limited to 5 requests per minute per identity/key.

### Frontend behavior

- After scheduling a downgrade, display `current_period_end` to the user — this is when the downgrade takes effect.
- Display `pending_plan_code` so the user can confirm the scheduled plan.
- If a different plan change is already scheduled (`409` with `downgrade_in_progress`), show the user what is pending and prompt them to cancel or wait before scheduling a new one.
- Safe to retry on network failure with the same `idempotency_key` — the second response will be `200` with the already-scheduled plan rather than a conflict.
- After `current_period_end`, refresh the subscription to confirm `plan_code` has changed to the target.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Downgrade scheduled (or already scheduled for this plan — idempotent no-op). |
| `400` | `target_plan_code` missing, not a checkout-supported plan, or not a lower tier. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `409` | A different plan change is already scheduled, or subscription is cancelled. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "not_a_downgrade",
    "message": "'business' is not a lower tier than the current plan 'team'. Use the upgrade endpoint instead.",
    "meta": {
      "current_plan_code": "team",
      "target_plan_code": "business"
    }
  }
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `subscription_not_found` | 404 | No active subscription for this workspace. |
| `cancelled_subscription` | 409 | Subscription is cancelled. |
| `target_plan_code_required` | 400 | `target_plan_code` was omitted from the body. |
| `downgrade_plan_unsupported` | 400 | `target_plan_code` is not `team` or `business`. |
| `not_a_downgrade` | 400 | `target_plan_code` is the same tier or a higher tier than current plan. |
| `downgrade_in_progress` | 409 | A different plan change is already scheduled. |
| `not_found` | 404 | Caller is not a workspace member or not an owner/admin. |

---

## POST /workspace/{workspace_id}/subscription/upgrade

Schedules an upgrade of the workspace's subscription to a higher plan tier. The change takes effect after the next successful payment — it records a `pending_plan_code` on the subscription but does not immediately transition the tier.

### Frontend intent

Call this route when the user selects a higher plan from the billing settings UI and confirms payment intent. The upgrade is scheduled immediately but activates only after the next billing cycle is paid. Pass `idempotency_key` to make retries safe. If a different plan change is already scheduled (upgrade or downgrade), this returns `409` — the UI should inform the user before letting them override it.

### Authentication

Bearer token required. The caller must be a workspace owner or admin for `workspace_id`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `workspace_id` | UUID | Yes | Valid UUID | The workspace whose subscription to upgrade. |

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_plan_code` | string | No | `team` or `business` | Required in practice. Must be strictly higher tier than the current plan. Passed case-insensitively (`TEAM` → `team`). |
| `idempotency_key` | string | No | Max 160 chars | Stable key for idempotent retries. If the same key is resubmitted with the same plan while a pending change already exists, the response is `200` — a no-op rather than a conflict. |
| `reason` | string | No | Max 500 chars | Free-text reason for the upgrade. Stored in subscription metadata. |
| `immediate` | boolean | No | Defaults to `false` | Accepted by every subscription lifecycle route; only cancel acts on it. |

```json
{
  "target_plan_code": "team",
  "idempotency_key": "upgrade:workspace-abc:team:2026-06-24T10:00:00Z",
  "reason": "Need more seats for the Q3 team expansion."
}
```

### Response

Status: `200`

Returns the updated subscription record with `pending_plan_code` set to the target plan.

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "plan_code": "explorer",
  "status": "active",
  "current_period_start": "2026-06-01T00:00:00+00:00",
  "current_period_end": "2026-07-01T00:00:00+00:00",
  "grace_period_started_at": null,
  "grace_period_ends_at": null,
  "pending_plan_code": "team",
  "cancel_at_period_end": false,
  "cancelled_at": null,
  "tier": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | UUID of the subscription record. |
| `plan_code` | string | The **current** plan — unchanged until the next successful payment. |
| `status` | string | Remains `"active"`. |
| `pending_plan_code` | string or null | The **scheduled** plan. Present when an upgrade is pending. The workspace tier changes to this value after the next payment is processed. |
| `cancel_at_period_end` | boolean or null | `false` — upgrading does not cancel the subscription. |

### Backend behavior

- Requires workspace owner/admin role via `require_workspace_admin()`.
- Uses `SELECT FOR UPDATE` to serialise concurrent lifecycle calls on the same subscription row.
- Raises `404` if no active subscription exists (status not in `active | past_due | grace_period`).
- Raises `409` if the subscription is cancelled.
- Normalises `target_plan_code` via `.lower().strip()` before all comparisons.
- **Checkout-plan validation**: raises `upgrade_plan_unsupported` (400) if the plan is not `team` or `business`.
- **Directional validation**: raises `upgrade_plan_unsupported` (400) if the plan is not a strictly higher tier than `current_plan_code`. Tier ordering: `explorer(0) < team(1) < business(2) < enterprise(3)`. The same error is returned for unknown plan codes (`ultra`) and non-upgradable codes (`enterprise`) — indistinguishable from the outside.
- **Pending-change guard**: if `pending_plan_code` is already set and differs from the target, raises `upgrade_in_progress` (409) or `downgrade_in_progress` (409) depending on whether the pending plan's tier is above or below the current tier. Resubmitting with the same `idempotency_key` while a pending change for the same plan exists returns `200` — idempotent no-op.
- **TOCTOU guard**: when `pending_plan_code` already equals the target plan, the subscription is re-read with `SELECT FOR UPDATE` before returning. If another concurrent request changed `pending_plan_code` in the interim, raises `upgrade_in_progress` (409) instead of silently proceeding.
- Sets `pending_plan_code` to the target plan. No tier change occurs immediately.
- Explicitly commits the transaction before returning, releasing the `SELECT FOR UPDATE` row lock immediately.
- Sends an in-app and email notification: "Subscription upgrade scheduled — your workspace will move from X to Y after the next successful payment."
- Logs `subscription_upgrade_requested` billing event with `target_plan_code`, `changed`, and the idempotency key (SHA256-truncated before logging).

### Frontend behavior

- After scheduling an upgrade, display `current_period_end` to the user — this is approximately when the upgrade takes effect (after the next billing cycle is paid and processed).
- Display `pending_plan_code` so the user can confirm the scheduled plan.
- If a different plan change is already scheduled (`409`), show the user what is pending and prompt them to cancel or wait before scheduling a new one.
- Safe to retry on network failure with the same `idempotency_key` — the second response will be `200` with the already-scheduled plan rather than a conflict.
- After `current_period_end` and payment confirmation, refresh the subscription to confirm `plan_code` has changed to the target.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Upgrade scheduled (or already scheduled for this plan — idempotent no-op). |
| `400` | `target_plan_code` missing, not a checkout-supported plan (`team`/`business`), or not a strictly higher tier. |
| `401` | Missing or invalid bearer token. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `409` | A conflicting plan change is already scheduled (upgrade-in-progress or downgrade-in-progress), or subscription is cancelled. |
| `429` | Rate limit exceeded (5/minute). |

### Error Response Shape

```json
{
  "detail": {
    "code": "upgrade_plan_unsupported",
    "message": "Unsupported upgrade target. Use 'team' or 'business'.",
    "meta": {
      "valid_targets": ["team", "business"]
    }
  }
}
```

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `subscription_not_found` | 404 | No active subscription for this workspace. |
| `cancelled_subscription` | 409 | Subscription is cancelled. |
| `target_plan_code_required` | 400 | `target_plan_code` was omitted from the body. |
| `upgrade_plan_unsupported` | 400 | `target_plan_code` is not `team` or `business`, or is not a strictly higher tier than the current plan. Also returned for unknown plan codes — error shape is indistinguishable. |
| `upgrade_in_progress` | 409 | A conflicting upgrade is already scheduled. |
| `downgrade_in_progress` | 409 | A downgrade is already scheduled. |
| `not_found` | 404 | Caller is not a workspace member or not an owner/admin. |

---

## GET /workspace-slots

Returns the caller's workspace slot allocation and current usage. Used to determine whether the user can create additional workspaces or needs to purchase a slot.

### Frontend intent

Call this route when rendering the workspace creation flow to show how many slots the user has left. If `requires_onboarding` is `true` and `workspace_slots_remaining` is `0`, prompt the user to purchase a slot before creating a workspace.

### Authentication

Bearer token required. The response is scoped to the authenticated user — no `workspace_id` parameter.

### Request

No body. No query parameters.

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_slots_total` | `int` | Total slots the user has purchased. New accounts default to `1`. |
| `active_owned_workspace_count` | `int` | Number of workspaces the user owns. |
| `workspace_slots_remaining` | `int` | `workspace_slots_total - active_owned_workspace_count`. Never negative (capped at `0`). |
| `requires_onboarding` | `bool` | `true` when the user has never created a workspace. Use this to show the onboarding prompt instead of the main dashboard. |

```json
{
  "workspace_slots_total": 3,
  "active_owned_workspace_count": 1,
  "workspace_slots_remaining": 2,
  "requires_onboarding": false
}
```

### Backend behavior

- Queries `WorkspaceMember.role == owner` for `user.id` — authoritative, not cached.
- Loads the `User` row by `user.id` to read `workspace_slots_total`. `workspace_slots_total` falls back to `1` only if the column is `null` on that row (legacy rows predating the column).

### Rate limiting

`GET /workspace-slots` is not separately rate-limited. The router-level read limiter applies.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Workspace slot allocation retrieved successfully. |
| `401` | Authentication required. |

## POST /workspace-slots/checkout

Initiates a Flutterwave card charge for one additional workspace slot. The product is fixed: one `extra_workspace_slot` per request.

### Frontend intent

Call this route when the user has `workspace_slots_remaining == 0` and clicks "Add a workspace", after collecting their card details. If `payment_link` is non-null, redirect the user there to complete 3DS/OTP; if null, branch on `status`. After payment completes, poll `GET /workspace-slots` to confirm the new slot is reflected.

Card fields are submitted raw over TLS and encrypted server-side (AES-256-GCM) before reaching Flutterwave; raw values are never persisted or logged.

### Authentication

Bearer token required. No workspace scoping — this is a user-level purchase.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `currency` | `string` | No | `"USD"` or `"NGN"` | Defaults to `"USD"`. |
| `idempotency_key` | `string` | Yes | 1-160 chars, no control chars | Must be unique per checkout. Use `ws_slot:<uuid>` or similar. |
| `redirect_url` | `string` | Yes | Must be `https://` | URL Flutterwave redirects to after payment. |
| `card` | `object` | Yes | Same card fields as `POST /checkout` | `card_number` (12-19 digits), `expiry_month` (`1`-`12`), `expiry_year` (2-4 digits), `cvv` (3-4 digits). |

```json
{
  "currency": "USD",
  "idempotency_key": "ws_slot:a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "redirect_url": "https://app.example.com/billing",
  "card": {
    "card_number": "4111111111111111",
    "expiry_month": "09",
    "expiry_year": "2030",
    "cvv": "123"
  }
}
```

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `status` | `string` | Provider charge status: `succeeded`, `pending`, `failed`, or `voided`. |
| `payment_link` | `string \| null` | 3DS/OTP redirect URL. Null when the charge completed synchronously — branch on `status` instead. |
| `tx_ref` | `string` | Flutterwave charge id for this checkout session. |
| `purchase_intent_id` | `uuid` | Internal purchase intent record. |
| `checkout_intent_id` | `uuid` | Internal checkout session record. |
| `amount_minor` | `int` | Amount in minor currency units (e.g. `2500` = $25.00). |
| `amount`, `amount_decimal`, `amount_display` | `string` | Decimal representations for display. |
| `currency` | `string` | Matches the request. |
| `product_type` | `string` | Always `"workspace_slot"`. |
| `product_code` | `string` | Always `"extra_workspace_slot"`. |
| `expires_at` | `string \| null` | ISO-8601 expiry of the Flutterwave checkout session. |

```json
{
  "status": "pending",
  "payment_link": "https://checkout.flutterwave.com/...",
  "tx_ref": "chg_abc12345def67890",
  "purchase_intent_id": "...",
  "checkout_intent_id": "...",
  "amount_minor": 2500,
  "amount": "25.00",
  "amount_decimal": "25.00",
  "amount_display": "$25.00",
  "currency": "USD",
  "product_type": "workspace_slot",
  "product_code": "extra_workspace_slot",
  "expires_at": "2024-01-15T12:30:00Z"
}
```

### Backend behavior

- Creates a `PurchaseIntent` with `status=pending`, keyed on `actor_user_id + idempotency_key`.
- Creates a `CheckoutIntent` with `status=pending`.
- Encrypts the card fields (AES-256-GCM) and calls the Flutterwave v4 API: resolves the provider customer (created once per user and cached; idempotent on conflict), registers an encrypted payment method, then creates a direct charge.
- On success: commits `PurchaseIntent` and `CheckoutIntent` with the provider charge id, charge status, and any 3DS redirect URL.
- On provider failure: sets `CheckoutIntent.status=failed`, `PurchaseIntent.status=checkout_failed`, commits, and raises a mapped error — `payment_provider_timeout` (504) on timeout, `payment_provider_unavailable` (503) on a provider 5xx/network failure (both `can_retry: true`), or `payment_provider_rejected` (502) on a provider 4xx (`can_retry: false`, `provider_status` set).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Checkout session created or reused. |
| `400` | Missing/blank `idempotency_key`, invalid redirect URL, or invalid currency. |
| `422` | Request body failed schema validation (missing `card`, malformed card fields, non-HTTPS `redirect_url`). |
| `429` | Rate limit exceeded. |
| `502` | Provider rejected the request (Flutterwave 4xx). Not retryable — see `payment_provider_rejected`. |
| `503` | Provider unavailable (Flutterwave 5xx/network) or product price unavailable. |
| `504` | Provider timeout. |
| `404` | The workspace slot product does not exist or is not supported. |
| `409` | A checkout for this key is already in progress, consumed or not reusable. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `idempotency_key_required` | 400 | `idempotency_key` is missing or blank. |
| `idempotency_key_too_long` | 400 | `idempotency_key` exceeds 160 characters. |
| `invalid_idempotency_key` | 400 | `idempotency_key` contains control characters. |
| `idempotency_conflict` | 409 | Idempotency key conflicts with another checkout payload. |
| `redirect_url_required` | 400 | `redirect_url` is missing. |
| `invalid_redirect_url` | 400 | `redirect_url` is not HTTPS, contains credentials, has no host, has an invalid port, or is not on an allowed origin. |
| `product_price_unavailable` | 503 | Price is not available for the requested currency. |
| `checkout_intent_not_reusable` | 409 | Checkout session is completed, expired, or cancelled. |
| `checkout_intent_consumed` | 409 | Checkout session is consumed. |
| `checkout_in_progress` | 409 | A pending checkout session already exists. |
| `payment_provider_timeout` | 504 | Flutterwave timed out. `meta.can_retry` is `true` — safe to retry. |
| `payment_provider_unavailable` | 503 | Flutterwave returned a 5xx or a network failure. `meta.can_retry` is `true` — safe to retry. |
| `payment_provider_rejected` | 502 | Flutterwave returned a 4xx (e.g. invalid redirect URL, invalid card). `meta.can_retry` is `false` and `meta.provider_status` carries the upstream status — do **not** retry; surface the failure to the user. |

### Rate limiting

Rate-limited per `RATE_LIMIT_BILLING_PURCHASE_INTENT` setting. Exceeding the limit returns `429 Too Many Requests`.

---

## GET /workspace-slots/ledger

Returns the caller's workspace slot transaction history: every purchase and consumption of slots, ordered newest-first. Capped at 100 rows.

### Frontend intent

Call this route to render the billing history section of the account settings page. Show each entry's `created_at`, `delta`, and `reason`. There is no pagination — if the user needs all rows, they should use the SQL surface.

### Authentication

Bearer token required. The ledger is scoped to the authenticated user, not a workspace.

### Request

No body. No query parameters.

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `[].id` | `uuid` | Ledger entry ID. |
| `[].user_id` | `uuid` | Always the authenticated user. |
| `[].delta` | `int` | Positive for purchases, negative for consumption. |
| `[].reason` | `string` | Human-readable reason: `"workspace_slot_purchased"`, `"workspace_slot_consumed"`, etc. |
| `[].purchase_intent_id` | `uuid \| null` | Present for purchase entries. |
| `[].payment_id` | `uuid \| null` | Present for completed purchase entries. |
| `[].created_at` | `string` | ISO-8601 creation timestamp. |
| `[].meta` | `object` | Filtered metadata. Only allowlisted keys (`invoice_id`) are returned. |

```json
[
  {
    "id": "a1b2c3d4-...",
    "user_id": "e5f6a7b8-...",
    "delta": 1,
    "reason": "workspace_slot_purchased",
    "purchase_intent_id": "f7g8h9i0-...",
    "payment_id": null,
    "created_at": "2024-01-10T09:00:00Z",
    "meta": {}
  }
]
```

### Backend behavior

- Queries `WorkspaceSlotLedger` where `user_id == user.id`, ordered by `created_at DESC, id DESC`.
- **No pagination**: hardcoded `limit(100)`. Results are truncated silently if more than 100 entries exist. There is no `has_more` indicator, no cursor, no offset.

### Rate limiting

`30/minute` per user. Applies to the `GET` route only. Exceeding the limit returns `429 Too Many Requests`.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Workspace slot ledger retrieved successfully. |
| `401` | Authentication required. |

## GET /invoices

Returns invoices billed directly to the caller's own billing account — i.e. purchases that have no `workspace_id`, such as workspace slot purchases. `GET /workspace/{workspace_id}/invoices` cannot return these: that route filters by `workspace_id`, and slot-purchase invoices are created with `workspace_id = null` by design (slots are billed to the user, not a workspace).

### Frontend intent

Call this route to render receipts/invoices for user-level purchases (currently: workspace slots) in account settings. Use `GET /workspace/{workspace_id}/invoices` instead for workspace-level billing (subscriptions, AI credit refills).

### Authentication

Bearer token required. The response is scoped to billing accounts owned by the authenticated user (`BillingAccount.owner_user_id == user.id`) — no `workspace_id` parameter.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | 1-100, default 20 | Maximum number of invoices to return. |
| `offset` | integer | No | ≥0, default 0 | Number of invoices to skip. |

### Response

Status: `200`

Returns a paginated list of the caller's own-account invoices, ordered by creation date (newest first). Same shape as `GET /workspace/{workspace_id}/invoices`.

```json
[
  {
    "id": "78e9878b-b50b-423d-aca5-0b2303a150ab",
    "invoice_number": "CALY-20260707-9F860183",
    "billing_account_id": "8e90a1b2-c3d4-5e6f-7a8b-9c0d1e2f3a4b",
    "workspace_id": null,
    "subtotal_minor": 800,
    "tax_minor": 0,
    "amount_minor": 800,
    "amount_due_minor": 0,
    "amount_paid_minor": 800,
    "currency": "USD",
    "status": "paid",
    "issued_at": "2026-07-07T14:41:03.901092+00:00",
    "due_at": null,
    "paid_at": "2026-07-07T14:41:03.901092+00:00",
    "created_at": "2026-07-07T14:41:03.916260+00:00",
    "pdf_url": null,
    "product_type": "workspace_slot",
    "plan_code": "extra_workspace_slot"
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID | Durable internal invoice id. |
| `invoice_number` | string | Human-readable invoice number, format `CALY-YYYYMMDD-<hex>`. |
| `billing_account_id` | UUID or null | The user's own billing account (`workspace_id = null` on that account). |
| `workspace_id` | UUID or null | Always `null` on this route — included for shape parity with the workspace invoice routes. |
| `subtotal_minor` | integer | Pre-tax subtotal in minor units. |
| `tax_minor` | integer | Tax amount in minor units. |
| `amount_minor` | integer | Total amount (subtotal + tax) in minor units. |
| `amount_due_minor` | integer | Outstanding amount due. |
| `amount_paid_minor` | integer | Amount already paid. |
| `currency` | string | `USD` or `NGN`. |
| `status` | string | `draft`, `open`, `paid`, `void`, or `uncollectible`. |
| `issued_at` | string or null | When invoice was issued. |
| `due_at` | string or null | Payment due date. |
| `paid_at` | string or null | When payment was received. |
| `created_at` | string | Record creation timestamp. |
| `pdf_url` | string or null | URL to download invoice PDF, if available. |
| `product_type` | string or null | One of `subscription`, `workspace_slot`, `ai_refill`. On this route it is virtually always `workspace_slot`, since that is the only product type currently billed to the user's own account rather than a workspace. `null` if the invoice has no lines with a recorded product type. |
| `plan_code` | string or null | The specific product code billed (e.g. `extra_workspace_slot`). `null` if not applicable or not recorded. |

### Backend behavior

- Joins `Invoice` to `BillingAccount` and filters `BillingAccount.owner_user_id == user.id` — this is the ownership check; there is no separate workspace-admin gate since these invoices are not workspace-scoped.
- Returns invoices ordered by `created_at` DESC (newest first).
- Applies pagination via `limit` (default 20, max 100) and `offset` (default 0).
- Logs `invoice_count` for observability.
- `product_type`/`plan_code` are rolled up from the invoice's `InvoiceLine` rows (first non-null value found), not stored directly on the invoice.

### Frontend behavior

- Use `limit` and `offset` for pagination.
- `workspace_id` is always `null` in this route's response — do not use it to link the invoice to a workspace.
- Use `product_type` to label the purchase type rather than assuming every row here is a workspace slot purchase — new user-billed product types may be added in the future.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Invoices returned successfully (empty list if the caller has none). |
| `401` | Missing or invalid bearer token. |
| `429` | Rate limit exceeded. |

### Error Response Shape

This route has no route-specific error codes beyond the domain-wide auth/rate-limit codes — see [Error Codes](#error-codes).

---

## GET /invoices/{invoice_id}

Returns a single invoice billed directly to the caller's own billing account.

### Frontend intent

Call this route when the user clicks into a specific invoice from the `GET /invoices` list, e.g. to view a receipt for a workspace slot purchase.

### Authentication

Bearer token required. Ownership is verified via `BillingAccount.owner_user_id == user.id` — an invoice belonging to another user's account, or to a workspace-scoped billing account, returns `404`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `invoice_id` | UUID | Yes | Valid UUID | The invoice ID. |

### Response

Status: `200`

Same shape as `GET /invoices`. See that section's field table.

### Backend behavior

- Joins `Invoice` to `BillingAccount` and filters `Invoice.id == invoice_id AND BillingAccount.owner_user_id == user.id` in a single query.
- Returns `404` for invoices that don't exist, belong to another user, or belong to a workspace-scoped billing account — the response does not distinguish between these cases, to avoid leaking invoice existence.

### Frontend behavior

- Display full invoice details with financial breakdown.
- Provide PDF download link if `pdf_url` is available.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Invoice returned successfully. |
| `401` | Missing or invalid bearer token. |
| `404` | Invoice not found, or not owned by the caller. |
| `429` | Rate limit exceeded. |

### Error Response Shape

```json
{
  "detail": {
    "code": "invoice_not_found",
    "message": "Invoice not found.",
    "meta": {}
  }
}
```

---

## GET /invoices/{invoice_id}/pdf

Returns the generated PDF for an invoice billed directly to the caller's own billing account, generating it on-demand if it doesn't exist yet or has expired.

### Frontend intent

Call this route to get the download URL for a slot-purchase invoice PDF. Check `status` before assuming `pdf_url` is populated — this route actively generates the PDF if needed rather than just looking one up. If `status` is `pending`, poll again shortly or wait for the "invoice ready" email.

### Authentication

Bearer token required. Same ownership check as `GET /invoices/{invoice_id}`.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `invoice_id` | UUID | Yes | Valid UUID | The invoice ID. |

### Response

Status: `200`

```json
{
  "pdf_url": "https://storage.example.com/invoices/inv-2026-0001.pdf",
  "status": "ready",
  "invoice_pdf_id": "1753b797-e1b8-521b-b81f-5e21e38d7cf0"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `pdf_url` | string or null | Presigned download URL, valid for a limited time (1 hour). Populated **only** when `status` is `ready`. Re-request this route for a fresh URL after it expires. |
| `status` | string | One of `pending`, `ready`, `failed` — see `GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf` for the full generation-lifecycle explanation, which is identical here. |
| `invoice_pdf_id` | UUID or null | Stable id of the generated PDF record, same across regenerations of this invoice under the same billing outcome. |

### Backend behavior

- Resolves the invoice via the same ownership-scoped lookup as `GET /invoices/{invoice_id}`.
- Requires the caller's personal billing profile (`legal_name`, `address_line1`, `country` — see `GET /billing-account`) to be complete; returns `400 billing_profile_incomplete` if not.
- Same idempotent generate-or-reuse behavior, 14-day freshness window, and sync-with-async-fallback generation flow as the workspace-scoped `/pdf` route.
- Rate-limited (`RATE_LIMIT_BILLING_INVOICE_PDF`, default 10/minute per identity).

### Frontend behavior

- Same as `GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf`: branch on `status`, treat `pdf_url` as short-lived, prompt for billing-profile completion on `400 billing_profile_incomplete`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Request succeeded — check `status` in the body for generation state. |
| `400` | `billing_profile_incomplete` — personal billing profile is missing required fields. |
| `401` | Missing or invalid bearer token. |
| `404` | Invoice not found, or not owned by the caller. |
| `429` | Rate limit exceeded. |
| `500` | `invoice_pdf_generation_failed` — an unexpected error occurred during rendering. |

### Error Response Shape

```json
{
  "detail": {
    "code": "billing_profile_incomplete",
    "message": "Complete your billing profile (legal name, address, country) before generating an invoice PDF.",
    "meta": { "missing_fields": ["legal_name", "address_line1"] }
  }
}
```

---
## GET /workspace/{workspace_id}/ai-credits

Returns the current AI credit balance for a workspace, broken down by grant type. Used to display credit availability in the workspace dashboard.

### Frontend intent

Call this route when rendering the AI credits section of the workspace settings. Show `total_remaining` as the primary number and the three buckets as drill-down detail. The response is safe to cache for a few seconds but refetch after any checkout or usage event.

### Authentication

Bearer token required. Caller must be a workspace owner or admin. Each case answers as follows:

| Case | Status | Body |
| --- | --- | --- |
| Workspace does not exist | `404` | `code: "not_found"` |
| Workspace exists but is inactive | `404` | `code: "not_found"` |
| Workspace exists and is active, caller is not a member | `404` | `code: "not_found"` |
| Caller is a member below admin (`editor` or `viewer`) | `403` | `code: "INSUFFICIENT_ROLE"`, `required_role: "admin"`, `current_role` set to the caller's role |
| Caller is an `owner` or `admin` | `200` | The balance below |

The first three answers are identical on purpose: a caller outside the workspace cannot tell whether it exists, so the route cannot be used to discover workspace IDs. A member already knows the workspace exists, so a role refusal says why.

### Request

No body. No query parameters. `workspace_id` comes from the URL path.

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | `uuid` | Matches the request path. |
| `monthly_remaining` | `int` | Credits from plan-level monthly allocation. No expiry; renewed each billing period. |
| `paid_refill_remaining` | `int` | Credits from one-time paid refills. Expires 90 days after purchase. |
| `rollover_remaining` | `int` | Credits rolled over from unused monthly allocation. Expires with the parent grant. |
| `manual_adjustment_remaining` | `int` | Credits from grants made by Calyphant support. Spent after the monthly allocation and before paid refills; may carry an expiry. `0` when none. |
| `total_remaining` | `int` | Always equals `monthly_remaining + paid_refill_remaining + rollover_remaining + manual_adjustment_remaining`. A 500 is returned if this invariant is violated. |

```json
{
  "workspace_id": "a1b2c3d4-...",
  "monthly_remaining": 450,
  "paid_refill_remaining": 3200,
  "rollover_remaining": 0,
  "manual_adjustment_remaining": 0,
  "total_remaining": 3650
}
```

### Backend behavior

- Loads all active grants via `get_active_grants` (filters out fully consumed and expired grants). Operator grants (`manual_adjustment`) are included here and in spending, and hidden only from the grant history route.
- Computes each bucket by iterating grants and accumulating `quantity_remaining` by `grant_type`.
- Runs an invariant check: `bucket_total` must equal the sum of individual grant quantities. If they diverge (a future code bug), raises `balance_calculation_invariant_violated` (500).
- **No DB-level aggregation**: all grant rows are loaded into Python memory. Performance degrades linearly with the number of active grants — acceptable for now but worth noting.

### Rate limiting

`GET /workspace/{workspace_id}/ai-credits` is not separately rate-limited. The router-level read limiter applies.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | AI credit balances retrieved successfully. |
| `401` | Authentication required. |
| `403` | `INSUFFICIENT_ROLE`: caller is a member of the workspace with role `editor` or `viewer`. |
| `403` | Another ForbiddenCode from the auth layer, for example `ACCOUNT_NOT_VERIFIED` on an API key. |
| `404` | `not_found`: workspace does not exist. |
| `404` | `not_found`: workspace exists but is inactive. Same body as above. |
| `404` | `not_found`: workspace is active but the caller is not a member. Same body as above, so the caller cannot tell the three apart. |

## POST /workspace/{workspace_id}/ai-credits/refills/checkout

Initiates a Flutterwave card charge for a one-time purchase of AI credits. Grants are credited to the workspace only after Flutterwave calls the webhook with a successful payment event.

### Frontend intent

Call this route when the user selects an AI refill bundle from the workspace billing settings and has entered their card details. If `payment_link` is non-null, redirect the user there to complete 3DS/OTP; if null, branch on `status`. After payment completes, poll `GET /workspace/{workspace_id}/ai-credits` to confirm credits appear. If the Flutterwave redirect is never received (user closed tab), poll up to 10 minutes using the same `idempotency_key` to retrieve the existing checkout intent.

Card fields are submitted raw over TLS and encrypted server-side (AES-256-GCM) before reaching Flutterwave; raw values are never persisted or logged.

### Authentication

Bearer token required. Caller must be a workspace owner or admin.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `product_code` | `string` | Yes | Must be one of: `ai_refill_1000` (1,000 credits), `ai_refill_5000` (5,000 credits), `ai_refill_10000` (10,000 credits). | Rejected at the schema layer with a 422 if unrecognized — the service layer check is defense-in-depth. |
| `currency` | `string` | No | `"USD"` or `"NGN"`. Defaults to `"USD"`. | Price in NGN is `USD * NGN_PER_USD`. |
| `idempotency_key` | `string` | Yes | 1–160 chars, no control characters. | Must be unique per checkout. Use `ai_refill:<uuid>` or similar. |
| `redirect_url` | `string` | Yes | Must be `https://` on an allowed origin. | Schema layer validates HTTPS scheme. Service layer validates the origin is in `APP_BASE_URL` or `CORS_ORIGINS`. |
| `card` | `object` | Yes | Same card fields as `POST /checkout` | `card_number` (12-19 digits), `expiry_month` (`1`-`12`), `expiry_year` (2-4 digits), `cvv` (3-4 digits). |

```json
{
  "product_code": "ai_refill_5000",
  "currency": "USD",
  "idempotency_key": "ai_refill:a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "redirect_url": "https://app.example.com/billing",
  "card": {
    "card_number": "4111111111111111",
    "expiry_month": "09",
    "expiry_year": "2030",
    "cvv": "123"
  }
}
```

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `status` | `string` | Provider charge status: `succeeded`, `pending`, `failed`, or `voided`. |
| `payment_link` | `string \| null` | 3DS/OTP redirect URL. Null when the charge completed synchronously — branch on `status` instead. |
| `tx_ref` | `string` | Flutterwave charge id for this checkout session. |
| `purchase_intent_id` | `uuid` | Internal purchase intent record. Do not share externally. |
| `checkout_intent_id` | `uuid` | Internal checkout session record. Do not share externally. |
| `amount_minor` | `int` | Amount in minor currency units (e.g. `2000` = $20.00 for `ai_refill_5000` in USD). |
| `amount`, `amount_decimal`, `amount_display` | `string` | Decimal representations for display. |
| `currency` | `string` | Matches the request. |
| `product_type` | `string` | Always `"ai_refill"`. |
| `product_code` | `string` | Matches the request (e.g. `"ai_refill_5000"`). |
| `expires_at` | `string \| null` | ISO-8601 expiry timestamp for the Flutterwave checkout session. |

```json
{
  "status": "pending",
  "payment_link": "https://checkout.flutterwave.com/...",
  "tx_ref": "chg_abc12345def67890",
  "purchase_intent_id": "...",
  "checkout_intent_id": "...",
  "amount_minor": 2000,
  "amount": "20.00",
  "amount_decimal": "20.00",
  "amount_display": "$20.00",
  "currency": "USD",
  "product_type": "ai_refill",
  "product_code": "ai_refill_5000",
  "expires_at": "2024-01-15T12:30:00Z"
}
```

### Backend behavior

- Schema layer validates `product_code` against `AI_REFILL_PRODUCT_CODES` (1,000 / 5,000 / 10,000) — returns 422 on invalid value.
- Schema layer validates `redirect_url` is HTTPS with a hostname — returns 422 on invalid URL.
- Service layer `_validate_checkout_redirect_url` validates the origin is in `APP_BASE_URL` or `CORS_ORIGINS` — defense-in-depth, returns 400 if origin is not allowed.
- Creates a `PurchaseIntent` with `status=pending`, keyed on `actor_user_id + idempotency_key`.
- Creates a `CheckoutIntent` with `status=pending`.
- Encrypts the card fields (AES-256-GCM) and calls the Flutterwave v4 API (resolve customer — created once per user and cached, idempotent on conflict; encrypted payment method; direct charge) with a 30-second total timeout and 10-second connect timeout.
- On provider **timeout** (504): sets `CheckoutIntent.status=failed`, `PurchaseIntent.status=checkout_failed`, commits both, raises `payment_provider_timeout` with `can_retry=true` in `meta`. The retry with the same idempotency key resets `checkout_failed → pending` and creates a fresh checkout intent.
- On provider **5xx / network error** (503): same pattern, `payment_provider_unavailable`, `can_retry=true`.
- On provider **4xx** (502): same pattern, `payment_provider_rejected`, `can_retry=false`, `meta.provider_status` set to the upstream status. Not retryable — a retry with the same inputs fails identically.
- On Flutterwave redirect already existing for the same checkout intent: returns the existing `payment_link` with `status=200`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Checkout session created or reused. |
| `400` | Missing/blank `idempotency_key`, redirect URL origin not allowed, or invalid currency. |
| `404` | Workspace not found or caller is not an owner/admin. |
| `422` | Request body failed schema validation (missing `card`, malformed card fields, invalid `product_code`, non-HTTPS `redirect_url`). |
| `429` | Rate limit exceeded (`3/10minutes` per user). |
| `502` | Provider rejected the request (Flutterwave 4xx). Not retryable — see `payment_provider_rejected`. |
| `503` | Provider unavailable (Flutterwave 5xx/network) or product price unavailable. |
| `504` | Provider timeout. |
| `409` | A checkout for this key is already in progress, consumed or not reusable. |

### Error Codes

| Code | HTTP | When |
| --- | --- | --- |
| `ai_refill_product_unsupported` | 400 | `product_code` is not a valid AI refill product (defence-in-depth after schema validation). |
| `idempotency_key_required` | 400 | `idempotency_key` is missing or blank. |
| `idempotency_key_too_long` | 400 | `idempotency_key` exceeds 160 characters. |
| `invalid_idempotency_key` | 400 | `idempotency_key` contains control characters. |
| `idempotency_conflict` | 409 | Idempotency key conflicts with another checkout payload. |
| `redirect_url_required` | 400 | `redirect_url` is missing. |
| `invalid_redirect_url` | 400 | `redirect_url` is not HTTPS, contains credentials, has no host, has an invalid port, or is not on an allowed origin. |
| `product_price_unavailable` | 503 | Price is not available for the requested currency. |
| `checkout_intent_not_reusable` | 409 | Checkout session is completed, expired, or cancelled. |
| `checkout_intent_consumed` | 409 | Checkout session is consumed. |
| `checkout_in_progress` | 409 | A pending checkout session already exists. |
| `not_found` | 404 | Workspace not found or caller is not an owner/admin (returned to prevent workspace enumeration). |
| `payment_provider_timeout` | 504 | Flutterwave timed out. `meta.can_retry` is `true` — safe to retry. |
| `payment_provider_unavailable` | 503 | Flutterwave returned a 5xx or a network failure. `meta.can_retry` is `true` — safe to retry. |
| `payment_provider_rejected` | 502 | Flutterwave returned a 4xx (e.g. invalid redirect URL, invalid card). `meta.can_retry` is `false` and `meta.provider_status` carries the upstream status — do **not** retry; surface the failure to the user. |

### Rate limiting

`3/10minutes` per user. Exceeding the limit returns `429 Too Many Requests`.

---

## GET /workspace/{workspace_id}/ai-credits/grants

Returns paginated AI credit grants for a workspace, ordered newest-first. Internal operator-created grants (`manual_adjustment`, `migration`) are excluded. Used to show the grant history in the workspace billing settings.

### Frontend intent

Call this route to render the AI credit grant history. Use `has_more` to show a "load more" button. Encode the last returned item's `created_at` and `id` as a base64 string (`created_at:grant_id`) and pass it as `cursor` to fetch the next page. Do not use this to compute balances — use `GET /workspace/{workspace_id}/ai-credits` instead.

### Authentication

Bearer token required. Caller must be a workspace owner or admin.

### Request

| Query param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | `int` | `50` | `1` – `200` | Number of grants per page. |
| `cursor` | `string \| null` | `null` | Base64-encoded `created_at:grant_id` | Opaque pagination cursor. Do not construct manually. |

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `items` | `array` | List of grant records, ordered newest-first. |
| `has_more` | `bool` | `true` when additional pages exist. Pass `cursor` to retrieve them. |

**Grant item fields:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` | Unique grant identifier. |
| `workspace_id` | `uuid` | Matches the request path. |
| `grant_type` | `string` | `"monthly_allocation"` (plan benefit, renewed each period), `"paid_refill"` (one-time purchase), `"rollover"` (unused monthly credits rolled over). `"manual_adjustment"` and `"migration"` grants are not returned. |
| `quantity_granted` | `int` | Total credits granted when this record was created. |
| `quantity_remaining` | `int` | Credits still available. Zero means the grant is fully spent. |
| `status` | `string` | Computed: `"active"` (has remaining and not expired), `"depleted"` (quantity_remaining is 0), `"expired"` (past expires_at). |
| `expires_at` | `string \| null` | ISO-8601 expiry. `null` for `monthly_allocation` grants (no expiry). `null` for rollover grants that inherit the parent's deadline. |
| `rollover_deadline_at` | `string \| null` | ISO-8601 deadline for rolling over unused credits. Only applicable to `paid_refill` grants. |
| `created_at` | `string` | ISO-8601 creation timestamp. |
| `meta` | `object` | Always `rollover_deadline_at` (string or `null`). No other key is ever returned. |

**Not returned** (intentionally omitted): `purchase_intent_id`, `invoice_id`, `source`.

```json
{
  "items": [
    {
      "id": "a1b2c3d4-...",
      "workspace_id": "e5f6a7b8-...",
      "grant_type": "paid_refill",
      "quantity_granted": 1000,
      "quantity_remaining": 320,
      "status": "active",
      "expires_at": "2024-04-15T00:00:00Z",
      "rollover_deadline_at": null,
      "created_at": "2024-01-15T12:00:00Z",
      "meta": {}
    }
  ],
  "has_more": false
}
```

### Backend behavior

- Queries `ai_credit_grants` where `workspace_id` matches and `grant_type IN (monthly_allocation, paid_refill, rollover)`, ordered by `created_at DESC, id DESC`.
- Pagination uses `limit + 1`: if `n + 1` rows are returned, `has_more = True` and the last row is discarded.
- Cursor is base64-encoded `created_at:grant_id` of the last item. Decoding failure is silently ignored — returns from the start.
- `status` is computed at transform time: `depleted` if `quantity_remaining == 0`, `expired` if `expires_at <= now`, otherwise `active`.

### Rate limiting

`GET /workspace/{workspace_id}/ai-credits/grants` is not separately rate-limited. The router-level read limiter applies.

---

### Status Codes

| Code | When |
| --- | --- |
| `200` | Credit grants page retrieved successfully. |
| `401` | Authentication required. |
| `403` | Caller is not owner or admin in target workspace. |
| `404` | Workspace not found. |
| `422` | Invalid pagination cursor. |

## GET /workspace/{workspace_id}/ai-credits/usage

Returns paginated AI credit usage ledger entries for a workspace, ordered newest-first. Each entry represents one atomic debit of credits from one grant. Used to show credit consumption history.

### Frontend intent

Call this route to render the AI credit usage history. Use `has_more` to show a "load more" button. Use `status=settled` to show settled transactions (the default). Use the optional `status` filter to show pending or failed debits if supported in the future. Do not use `source_id` to link back to individual messages — the format is not stable and may change.

### Authentication

Bearer token required. Caller must be a workspace owner or admin.

### Request

| Query param | Type | Default | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | `int` | `50` | `1` – `500` | Number of entries per page. |
| `cursor` | `string \| null` | `null` | Base64-encoded `occurred_at:entry_id` | Opaque pagination cursor. |
| `status` | `string \| null` | `null` | Must be one of `settled`, `pending`, or `failed`. Invalid values return 422. | Filter by debit status. Omit to return all statuses. |

### Response

Status: `200`

| Field | Type | Notes |
| --- | --- | --- |
| `items` | `array` | List of usage entries, ordered newest-first. |
| `has_more` | `bool` | `true` when additional pages exist. |

**Usage item fields:**

| Field | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` | Unique ledger entry identifier. |
| `workspace_id` | `uuid` | Matches the request path. |
| `actor_user_id` | `uuid \| null` | User who initiated the AI operation. `null` for system-initiated operations. |
| `resource` | `string` | Always `"ai_credit"`. |
| `quantity` | `int` | Number of credits debited. Always positive. |
| `idempotency_key` | `string \| null` | Format: `{operation_key}:{grant_id}:{debit_units}`. |
| `occurred_at` | `string` | ISO-8601 timestamp when the debit occurred. |
| `source_domain` | `string` | Domain that initiated the operation, e.g. `"ai"`. |
| `source_id` | `string \| null` | Identifier of the specific operation, e.g. `chat_msg_<id>`. Format depends on `source_domain`. Not stable — do not parse. |
| `status` | `string` | Always `"settled"` for ledger entries. Other statuses may be added. |
| `meta` | `object` | Always `operation` (string or `null`). No other key is ever returned. |

**Not returned** (intentionally omitted): `credit_grant_id` — no endpoint exists to look up a grant by ID.

```json
{
  "items": [
    {
      "id": "a1b2c3d4-...",
      "workspace_id": "e5f6a7b8-...",
      "actor_user_id": "f7g8h9i0-...",
      "resource": "ai_credit",
      "quantity": 12,
      "idempotency_key": "chat_completion:abc123:12",
      "occurred_at": "2024-01-15T14:30:00Z",
      "source_domain": "ai",
      "source_id": "chat_msg_abc123",
      "status": "settled",
      "meta": {"operation": "chat_completion"}
    }
  ],
  "has_more": false
}
```

### Backend behavior

- Queries `usage_ledger` where `workspace_id` matches, ordered by `occurred_at DESC, id DESC`.
- Applies `status` filter if provided (currently all entries are `settled`).
- Pagination uses `limit + 1`: if `n + 1` rows are returned, `has_more = True` and the last row is discarded.
- Cursor is base64-encoded `occurred_at:entry_id`. Decoding failure is silently ignored.
- Auth exceptions (`HTTPException`) are re-raised directly. All other DB exceptions are caught and re-raised as `ai_usage_fetch_failed` (500) — prevents internal error details from leaking to the client.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Credit usage page retrieved successfully. |
| `401` | Authentication required. |
| `403` | Caller is not owner or admin in target workspace. |
| `404` | Workspace not found. |
| `422` | Invalid pagination cursor or status filter. |

### Rate limiting

`GET /workspace/{workspace_id}/ai-credits/usage` is not separately rate-limited. The router-level read limiter applies.

---

## Rollout Controls

Rollout controls are lightweight feature-gating records used to enable, disable, or change the availability mode for billing product flows (checkout, webhooks, ai_refill, etc.) at global, workspace, or user scope. Every endpoint below requires `user.is_superadmin` — there is no lesser admin role that can manage rollout controls.

`key` must be one of: `ai_refill_checkout`, `checkout`, `subscription_checkout`, `webhook_fulfillment`, `workspace_slot_checkout`. `scope_type` is `global`, `workspace`, or `user`; use `scope_id` to target the chosen scope when applicable. `mode` values are `enabled`, `disabled`, `sales_only`, `maintenance` (see catalog availability semantics).

## GET /rollout-controls

Lists rollout controls across all keys/scopes, paginated.

### Authentication

Bearer token required. Caller must have `is_superadmin = true`.

### Request

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | int | No | `1`-`500`, default `100` | Page size. |
| `offset` | int | No | `>= 0`, default `0` | Page offset. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
      "key": "checkout",
      "scope_type": "global",
      "scope_id": null,
      "enabled": true,
      "mode": "enabled",
      "is_active": true,
      "starts_at": null,
      "expires_at": null,
      "reason": "Re-enabled after incident INC-142 resolved",
      "ticket_ref": "INC-142",
      "updated_by": "9c1a2b3d-4e5f-6789-abcd-ef0123456789",
      "created_at": "2026-05-01T00:00:00+00:00",
      "updated_at": "2026-06-10T12:00:00+00:00"
    }
  ],
  "has_more": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items[].id` | UUID | Rollout control record id. |
| `items[].key` | string | One of the five product-flow keys. |
| `items[].scope_type` | string | `global`, `workspace`, or `user`. |
| `items[].scope_id` | string or null | Set when `scope_type` is not `global`. |
| `items[].enabled` | boolean | Whether the flow is currently allowed. |
| `items[].mode` | string | `enabled`, `disabled`, `sales_only`, `maintenance`. |
| `items[].is_active` | boolean or null | Whether the control is within its `starts_at`/`expires_at` window right now. |
| `items[].starts_at` / `expires_at` | ISO-8601 string or null | Optional activation window. |
| `items[].reason` | string or null | Free-text justification recorded at create/update time. |
| `items[].ticket_ref` | string or null | Associated ticket reference (e.g. `INC-142`). |
| `items[].updated_by` | UUID or null | Actor who last changed this control. |
| `items[].created_at` / `updated_at` | ISO-8601 string | Record timestamps. |
| `has_more` | boolean | `true` when additional pages exist beyond `limit`+`offset`. |

### Backend behavior

- Rejects with `403 operator_required` if the caller is not `is_superadmin`.
- Orders by `(key, scope_type, scope_id, id)` for stable pagination.
- Rate-limited to 60 requests per minute.

### Status Codes

| Status | Condition |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not a superadmin (`operator_required`). |


## GET /rollout-controls/{key}

Fetches a single rollout control by key and scope.

### Frontend intent

Call from the operator admin console to inspect the active rollout flag and maintenance mode for a specific product flow.

### Authentication

Bearer token required. Caller must have `is_superadmin = true`.

### Request

Path parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | string | Yes | One of the five product-flow keys. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `scope_type` | string | No | `global`\|`workspace`\|`user`, default `global` | Scope to look up. |
| `scope_id` | UUID | No | — | Required in practice when `scope_type != global`. |

### Response

Status: `200`

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "key": "checkout",
  "scope_type": "global",
  "scope_id": null,
  "enabled": true,
  "mode": "enabled",
  "is_active": true,
  "starts_at": null,
  "expires_at": null,
  "reason": "Re-enabled after incident INC-142 resolved",
  "ticket_ref": "INC-142",
  "updated_by": "9c1a2b3d-4e5f-6789-abcd-ef0123456789",
  "created_at": "2026-05-01T00:00:00+00:00",
  "updated_at": "2026-06-10T12:00:00+00:00"
}
```

Same item shape as one entry in `GET /billing/rollout-controls`'s `items` array.

### Backend behavior

- Confirms caller has superadmin privileges (`operator_required`).
- Queries `rollout_controls` table by key and scope. Returns 404 if not found.

### Status Codes

| Status | Condition |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not a superadmin (`operator_required`). |
| `404` | No control exists for this `key`+`scope_type`+`scope_id` combination (`rollout_control_not_found`). |


## GET /rollout-controls/{key}/audit

Lists audit records for a rollout control — who changed it, when, and what changed.

### Frontend intent

Call when viewing the audit log in the operator admin console to see historical modifications to a rollout gate.

### Authentication

Bearer token required. Caller must have `is_superadmin = true`.

### Request

Path parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | string | Yes | One of the five product-flow keys. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `scope_type` | string | No | `global`\|`workspace`\|`user` | Filter by scope. |
| `scope_id` | UUID | No | — | Filter by scope id. |
| `limit` | int | No | `1`-`100`, default `100` | Page size. |
| `cursor` | string | No | Pattern `"{last_id}:{last_created_at}"` | From a prior response's `next_cursor`. |

### Response

Status: `200`

```json
{
  "items": [
    {
      "id": "a1b2c3d4-e5f6-7890-abcd-ef0123456789",
      "control_key": "checkout",
      "scope_type": "global",
      "scope_id": null,
      "old_enabled": false,
      "new_enabled": true,
      "old_mode": "maintenance",
      "new_mode": "enabled",
      "changed_by": "9c1a2b3d-4e5f-6789-abcd-ef0123456789",
      "reason": "Re-enabled after incident INC-142 resolved",
      "ticket_ref": "INC-142",
      "request_id": "req_8f3e2a1b",
      "created_at": "2026-06-10T12:00:00+00:00"
    }
  ],
  "has_more": false,
  "next_cursor": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `items[].id` | UUID | Audit record id. |
| `items[].control_key` | string | The rollout control key this entry belongs to. |
| `items[].scope_type` / `scope_id` | string / string or null | Scope of the change. |
| `items[].old_enabled` / `new_enabled` | boolean or null | Enabled flag before/after the change. |
| `items[].old_mode` / `new_mode` | string or null | Mode before/after the change. |
| `items[].changed_by` | UUID or null | Actor who made the change. |
| `items[].reason` | string | Justification recorded at change time. |
| `items[].ticket_ref` | string or null | Associated ticket reference. |
| `items[].request_id` | string or null | Request id the change was made under, for cross-referencing logs. |
| `items[].created_at` | ISO-8601 string | When the change was recorded. |
| `has_more` | boolean | `true` when additional pages exist. |
| `next_cursor` | string or null | Pass as `cursor` to fetch the next page; pattern `"{last_id}:{last_created_at}"`. |

### Status Codes

| Status | Condition |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not a superadmin (`operator_required`). |


## POST /rollout-controls

Creates a rollout control. Idempotent on `(key, scope_type, scope_id)` — creating a control that already exists returns the existing record rather than erroring.

### Authentication

Bearer token required. Caller must have `is_superadmin = true`.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `key` | string | Yes | One of the five product-flow keys | Which flow this control gates. |
| `scope_type` | string | No | `global`\|`workspace`\|`user`, default `global` | — |
| `scope_id` | UUID | No | — | Required when `scope_type != global`. |
| `enabled` | boolean | Yes | — | Whether the flow is allowed. |
| `mode` | string | No | `enabled`\|`disabled`\|`sales_only`\|`maintenance`, default `disabled` | — |
| `reason` | string | Yes | 1-1000 chars | Justification, stored on the control and its audit trail. |
| `ticket_ref` | string | No | — | Associated ticket reference. |
| `starts_at` / `expires_at` | ISO-8601 string | No | — | Optional activation window. |

```json
{
  "key": "checkout",
  "scope_type": "global",
  "enabled": true,
  "mode": "enabled",
  "reason": "Enable checkout globally",
  "ticket_ref": "OPS-101"
}
```

### Response

Status: `201` (or `200` if existing record returned)

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "key": "checkout",
  "scope_type": "global",
  "scope_id": null,
  "enabled": true,
  "mode": "enabled",
  "is_active": true,
  "starts_at": null,
  "expires_at": null,
  "reason": "Enable checkout globally",
  "ticket_ref": "OPS-101",
  "updated_by": "9c1a2b3d-4e5f-6789-abcd-ef0123456789",
  "created_at": "2026-06-10T12:00:00+00:00",
  "updated_at": "2026-06-10T12:00:00+00:00"
}
```

- `201` with the created control when no control existed for this `(key, scope_type, scope_id)`.
- `200` with the existing control when one already exists — no new record is created and no audit entry is written for this call.

### Backend behavior

- Rejects with `403 operator_required` if the caller is not `is_superadmin`.
- Logs `rollout_control_created` billing event including old/new `enabled`/`mode` for observability.
- Rate-limited to 20 requests per minute.

### Status Codes

| Status | Condition |
| --- | --- |
| `201` | Control created. |
| `200` | Control with this key+scope already existed; returned as-is. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not a superadmin (`operator_required`). |
| `422` | Validation failure (e.g. invalid `key`, `reason` too short/long). |
| `400` | The rollout control is invalid or its state is inconsistent. |
| `409` | Rollout control with this key and scope already exists |


## PATCH /rollout-controls/{key}

Updates an existing rollout control's enabled state, mode, or metadata.

### Authentication

Bearer token required. Caller must have `is_superadmin = true`.

### Request

Path parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `key` | string | Yes | One of the five product-flow keys. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `scope_type` | string | No | `global`\|`workspace`\|`user`\|`provider`\|`cohort`, default `global` | Scope of the control to update. |
| `scope_id` | UUID | No | — | Scope id to update. |

Body (all fields optional — only supplied fields change):

| Field | Type | Notes |
| --- | --- | --- |
| `scope_type` | string | Accepted for symmetry with the create body but ignored: the control to update is chosen by the `scope_type` query parameter. Default `global`. |
| `enabled` | boolean or null | New enabled state. |
| `mode` | string or null | New mode. |
| `reason` | string or null | Justification for this change, recorded on the audit entry. |
| `ticket_ref` | string or null | Set to the literal string `"__clear__"` to clear an existing ticket reference; any other value replaces it. |
| `starts_at` / `expires_at` | ISO-8601 string or null | Update the activation window. |

Extra/unknown body fields are rejected (`extra="forbid"`).

```json
{
  "enabled": false,
  "mode": "maintenance",
  "reason": "Temporary gateway maintenance"
}
```

### Response

Status: `200`

```json
{
  "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "key": "checkout",
  "scope_type": "global",
  "scope_id": null,
  "enabled": false,
  "mode": "maintenance",
  "is_active": true,
  "starts_at": null,
  "expires_at": null,
  "reason": "Temporary gateway maintenance",
  "ticket_ref": null,
  "updated_by": "9c1a2b3d-4e5f-6789-abcd-ef0123456789",
  "created_at": "2026-06-10T12:00:00+00:00",
  "updated_at": "2026-06-10T12:05:00+00:00"
}
```

Updated control, same shape as `GET /billing/rollout-controls/{key}`.

### Backend behavior

- Rejects with `403 operator_required` if the caller is not `is_superadmin`.
- Writes an audit entry capturing `old_enabled`/`new_enabled` and `old_mode`/`new_mode`.
- Logs `rollout_control_updated` billing event.
- Rate-limited to 20 requests per minute.

### Status Codes

| Status | Condition |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid bearer token. |
| `403` | Caller is not a superadmin (`operator_required`). |
| `404` | No control exists for this `key`+`scope_type`+`scope_id` combination. |
| `422` | Validation failure, or an unknown body field. |
| `400` | The change would leave the rollout control in an inconsistent state. |


## Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-12-04 | Contract | No | The plain errors of these routes carry a code from one closed set (`BillingErrorCode`), such as `WEBHOOK_SIGNATURE_MISSING`, `WEBHOOK_SIGNATURE_INVALID`, `WEBHOOK_REJECTED` or `WEBHOOK_PROCESSING_FAILED`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Only the Flutterwave webhook route and the workspace membership `404` are covered; other billing errors keep their own domain codes. |
| 2026-11-23 | Contract | No | `GET /workspace/{workspace_id}/ai-credits` now tells the two refusals apart: a non-member still gets `404 not_found`, a member below admin now gets `403 INSUFFICIENT_ROLE` (was `404`). `404` is now declared in openapi.json. |
| 2026-11-22 | Contract | No | Every authenticated route declares its `403` as the shared typed union; billing's own `403` codes (`payment_instrument_access_denied`, `operator_required`, `billing_account_inactive`) are unchanged and included in it. See [Coded 403s](./teams.md#coded-403s). |
| 2026-11-19 | Contract | No | `POST /webhooks/flutterwave` declares its `{status}` acknowledgement (`ok`, or `accepted` with `202`). Wire shape unchanged. |
| 2026-11-19 | Added | No | `GET /workspaces/{id}/ai-credits` gains `manual_adjustment_remaining`, and `total_remaining` includes it. Credits granted by support were never counted or spent before; they now are, after the monthly allocation and before paid refills. |
| 2026-07-08 | Added / Fixed | No | **Added:** `POST /checkout/{checkout_intent_id}/authorize` — submits a pending PIN, OTP, or AVS (address verification) authorization step for an in-progress card charge. **Added:** `pending_authorization` field (`string \| null`, one of `pin`/`otp`/`avs`) on `POST /checkout`'s response — non-null when the card issuer requires this extra step before the charge can complete; `payment_link` stays null until it's submitted. **Fixed:** the 3DS/redirect flow on `POST /checkout` was silently broken in production — the backend checked `next_action.type` against the strings `"redirect"`/`"3ds_redirect"`, but Flutterwave's v4 API actually sends `"redirect_url"` (with the URL nested at `redirect_url.url`); every 3DS-requiring charge was hitting an unhandled-type error instead of returning a working `payment_link`. Also fixed: cards requiring PIN, OTP, or AVS previously hit the same unhandled-type error unconditionally — those auth models are now handled via the new `pending_authorization` field and `/authorize` route instead of failing every time. **Added:** `checkout_intent_not_found` (404) and `checkout_authorization_mismatch` (409) error codes. **Frontend migration:** check `pending_authorization` before `payment_link` on every `POST /checkout` response; when set, collect the matching field from the user and call the new `/authorize` route (see its section for the full request/response shape) — repeat until both `payment_link` and `pending_authorization` are null and `status` is terminal, since a PIN submission commonly chains directly into a new `pending_authorization: "otp"` rather than resolving immediately. No action needed for existing `payment_link`-only redirect handling — that path now actually works correctly for the first time. |
| 2026-07-08 | Changed | Yes | **Changed (breaking):** `GET /workspace/{workspace_id}/invoices/{invoice_id}/pdf` and `GET /invoices/{invoice_id}/pdf` response schema changed from `{"pdf_url": string \| null}` to `{"pdf_url": string \| null, "status": string, "invoice_pdf_id": uuid \| null}`. These routes now actively **generate** the invoice PDF on-demand (idempotently reusing a still-fresh generation, falling back to background completion + email when generation is slow) instead of reading a field that was never populated by anything — every prior call to these routes always returned `pdf_url: null`. **Added:** `billing_profile_incomplete` (400) and `invoice_pdf_generation_failed` (500) error codes; both routes now switched from the shared `RATE_LIMIT_BILLING_PAYMENT_INSTRUMENT` rate limit to a dedicated `RATE_LIMIT_BILLING_INVOICE_PDF` setting (same default value today, 10/minute, but independently configurable going forward). **Frontend migration:** stop checking only `pdf_url` for truthiness — branch on `status` (`pending`/`ready`/`failed`) first; `pdf_url` is a short-lived presigned URL (1 hour) valid only when `status` is `ready`, not a permanent link — re-request the route for a fresh one rather than caching it; handle `400 billing_profile_incomplete` by directing the user to complete the workspace/personal billing profile (see the two entries below). |
| 2026-07-08 | Added | No | **Added:** invoice PDF generation pipeline. PDFs are rendered from a WeasyPrint/Jinja2 template using the relevant billing account's legal/tax profile and the invoice's line items, uploaded to object storage, and kept for 14 days before being evicted by a scheduled cleanup sweep (regenerated on next request past that point). Generation is triggered automatically right after a payment is fulfilled (fire-and-forget — never blocks or can roll back the payment itself) and is also available on-demand via the two `.../pdf` routes documented below. No route contract changed in this entry by itself — see the following (2026-07-08, Changed) entry for the route-level schema change that exposes this pipeline to callers. **Frontend migration:** none required by this entry alone. |
| 2026-07-08 | Added | No | **Added:** `GET`/`PATCH /workspace/{workspace_id}/billing-account` and `GET`/`PATCH /billing-account` — legal/tax billing profile (legal name, tax ID, VAT number, postal address) for a workspace's or the caller's personal billing account. `GET` returns `404 billing_account_not_found` if no billing account exists yet for that scope (e.g. never purchased anything); `PATCH` creates the account if needed and only updates fields present in the request body, leaving omitted fields untouched. `country` must be a 2-letter ISO code and is normalized to uppercase server-side. **Added:** `billing_account_not_found` error code. This profile is a prerequisite for invoice PDF generation (see the following entries) — `legal_name`, `address_line1`, and `country` must all be set before a PDF can be generated for that account. **Frontend migration:** none required — these are new, additive routes. Build a billing-profile settings form against them if invoice PDFs are being adopted. |
| 2026-07-08 | Added | No | **Added:** `product_type` and `plan_code` fields on the invoice response, returned by all four invoice routes (`GET /workspace/{workspace_id}/invoices`, `GET /workspace/{workspace_id}/invoices/{invoice_id}`, `GET /invoices`, `GET /invoices/{invoice_id}`). Previously an invoice gave no way to tell a workspace subscription invoice apart from a workspace-slot or AI-credit-refill invoice — `product_type` is one of `subscription`, `workspace_slot`, `ai_refill`, rolled up from the invoice's underlying line items; `plan_code` carries the specific plan/product code (e.g. `team`, `ai_refill_5000`, `extra_workspace_slot`). Both are `null` if the invoice has no lines with a recorded product type. **Frontend migration:** none required — both fields are additive and optional. Adopt `product_type` anywhere the UI needs to distinguish invoice purpose (e.g. billing history filters/labels) instead of inferring it from `amount_minor` or context. |
| 2026-07-07 | Added / Fixed | No | **Added:** `GET /invoices`, `GET /invoices/{invoice_id}`, `GET /invoices/{invoice_id}/pdf` — user-scoped invoice routes (ownership via `BillingAccount.owner_user_id`) for purchases with no `workspace_id`, e.g. workspace slots. Previously these invoices existed and were marked `paid` in the database but were unreachable through any endpoint, since `GET /workspace/{workspace_id}/invoices` filters by `workspace_id` and slot-purchase invoices have `workspace_id = null`. **Fixed:** `GET /workspace-slots` was reading `workspace_slots_total` off the JWT-derived auth object (which has no such field) instead of the `User` DB row, so it always returned the schema default of `1` regardless of how many slots the user had actually purchased; it now loads the `User` row by id. No response schema changed on `GET /workspace-slots` — only the correctness of the `workspace_slots_total` value returned. **Frontend migration:** none required for existing routes; adopt `GET /invoices` to surface slot-purchase receipts, which were previously not displayable anywhere in the product. |
| 2026-07-07 | Changed | Yes | Provider-error taxonomy split by retryability on all three checkout routes (`POST /checkout`, `POST /workspace-slots/checkout`, `POST /workspace/{workspace_id}/ai-credits/refills/checkout`). **Changed (breaking):** a Flutterwave **4xx** rejection previously returned `503 payment_provider_unavailable` with `meta.can_retry: true`; it now returns **`502 payment_provider_rejected`** with `meta.can_retry: false` and `meta.provider_status` (the upstream status). `payment_provider_unavailable` (503) and `payment_provider_timeout` (504) are now scoped to provider 5xx/network failures and timeouts respectively — both still `can_retry: true`. **Added (non-breaking):** `payment_provider_rejected` error code; `provider_status` field in its `meta`. **Fixed (docs):** backend-behavior notes for all checkout routes previously said the flow "creates a customer" on every checkout — corrected to reflect that the provider customer is now created once per `(user, provider)`, cached, and resolved idempotently (a provider "customer already exists" conflict is transparently resolved and never surfaces to the client). No request or response schema changed. **Frontend migration:** stop auto-retrying on `503`/`can_retry` alone — a `502 payment_provider_rejected` (`can_retry: false`) is permanent for that request and must be surfaced to the user (e.g. invalid redirect URL or card), not retried; add a handler for HTTP `502` / code `payment_provider_rejected` alongside the existing `503`/`504` handling. |
| 2026-07-06 | Breaking | Yes | Flutterwave migrated to API v4 direct card charges. **Added (breaking):** required `card` object (`card_number`, `expiry_month`, `expiry_year`, `cvv`) on `POST /checkout`, `POST /workspace-slots/checkout`, and `POST /workspace/{workspace_id}/ai-credits/refills/checkout` — requests without it now fail with 422. **Changed (breaking):** checkout response `payment_link` is now `string \| null` (null when the charge completes synchronously) and a required `status` field was added (`succeeded`, `pending`, `failed`, `voided`); `tx_ref` is now the Flutterwave charge id instead of the `caly_…` transaction reference. **Changed (non-breaking):** webhook charge verification now uses v4 `GET /charges/{id}` with OAuth2 client-credentials; the `flutterwave-signature` scheme is unchanged. **Frontend migration:** collect card fields in the checkout UI and send them in `card`; replace unconditional redirects to `payment_link` with: redirect only when `payment_link` is non-null, otherwise branch on `status`; treat `tx_ref` as an opaque charge id. |
| 2026-06-29 | Fixed | No | Documentation sync: added missing error codes to global error table (`idempotency_key_too_long`, `checkout_intent_consumed`, `redirect_url_required`, `unsupported_product_type`, `unsupported_product`, `checkout_plan_unsupported`, `checkout_product_type_unsupported`, `product_price_unavailable`, `workspace_id_required`, `payment_instrument_access_denied`, `card_fingerprint_owner_conflict`, `card_fingerprint_payload_conflict`). Added per-route error code tables to `POST /checkout`, `POST /purchase-intents`, and `POST /payment-instruments`. Fixed `payment_provider_timeout` and `payment_provider_unavailable` meta from `{}` to `{"can_retry": true, "checkout_intent_id": "..."}`. Fixed response status codes for `POST /workspace-slots/checkout` and `POST /ai-credits/refills/checkout` from `202` to `200`. |
| 2026-06-26 | Breaking | Yes | Webhook signature verification upgraded to Flutterwave v3 (`flutterwave-signature` header, base64-encoded HMAC-SHA256). Legacy `verif-hash` header removed. Auth failures on workspace-scoped billing routes now return `404` instead of `403` to prevent workspace enumeration. All response `meta` fields filtered through per-entity allowlists. AI usage `status` query param validated against `Literal["settled", "pending", "failed"]`. `checkout_failed` added to purchase intent status enum. Rollout audit `next_cursor` now returned in paginated responses. Pending plan transitions (`pending_plan_code`) are now fulfilled by a periodic background task every 15 minutes. |
| 2026-06-24 | Breaking | No | `POST /resume` and `POST /downgrade` now use `SELECT FOR UPDATE` locking, rate-limited (5/min), include `idempotency_key` in request, return no-op instead of error for already-active/already-scheduled state, and reject non-downgrade targets with directional validation. |
| 2026-06-25 | Fix | No | `POST /webhooks/flutterwave` hardened: atomic `INSERT ... ON CONFLICT` webhook claim (no double-fulfillment); `FOR UPDATE` on subscription upgrades and subdomain allocation; `IntegrityError` retry on billing account creation; failed payments mark intent/checkout terminal (no retry storms); notifications deferred until fulfillment commit; `ai_refill` product_code parsing now raises descriptive errors; explicit missing-header check; rate-limited (120/min); `event_status` internal state no longer exposed; HTTP 202 for non-terminal. Flutterwave keys split into sandbox/production pairs; `FLUTTERWAVE_ENV=production` blocks startup unless both `FLUTTERWAVE_PRODUCTION_SECRET_KEY` and `FLUTTERWAVE_PRODUCTION_WEBHOOK_SECRET` are set. |
| 2026-06-19 | Breaking | Yes | `idempotency_key` is required for checkout requests; `amount` is returned as a decimal string; `/billing/checkout` is subscription-only and rate-limited. |
| 2026-06-19 | Fix | No | Checkout now commits internal billing records before calling Flutterwave, reuses existing checkout sessions, rejects terminal checkout reuse, and enforces `(purchase_intent_id, provider)` uniqueness. |