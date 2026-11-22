# API Docs Folder

This folder is where we keep the plain map of what the app can ask the backend to do.

The idea is simple:

- each file talks about one part of the product
- the frontend should be able to open the right file and know what to send, what it gets back, and what can go wrong
- if a route changes, the matching file here should change too
- `openapi.json` at the repo root is the machine-readable OpenAPI 3.1 specification, kept in sync via `python scripts/export_openapi.py`
- both `tests/test_openapi_export.py` and `tests/test_docs_contract.py` enforce 100% agreement between FastAPI routes, `openapi.json`, and the domain docs in this folder
- if something is not written here, nobody should quietly depend on it
- this is not meant to be fancy writing; it is meant to stop guessing

So when we are evaluating or building a feature, this folder is the contract shelf.
We check the code, check the behavior, then make the doc match the real thing.
No hidden rules, no "just look in the backend", no half-known API behavior.

## How to use this folder

1. Find the product area below.
2. Open that file.
3. Use it as the source for what the frontend can rely on.
4. If the backend does something different, either the backend is wrong or the doc is stale. Fix the mismatch.

## Files in here

| Area | File | What it is for |
| --- | --- | --- |
| Admin | [admin.md](./admin.md) | Admin-only stuff and internal control surfaces. |
| AI | [ai.md](./ai.md) | AI provider and AI feature calls. |
| Audit | [audit.md](./audit.md) | Workspace-scoped audit trail and actor-attributed log. |
| Auth | [auth.md](./auth.md) | Login, tokens, identity, and auth flow. |
| Backups | [backups.md](./backups.md) | Backup, restore, schedules, recovery behavior, workspace-configured (BYO-S3) storage, and per-backup health / restore drills. |
| Billing | [billing.md](./billing.md) | Payments, plans, billing state, and Flutterwave flow. |
| Connections | [connections.md](./connections.md) | Database connections and connection health. |
| Extensions | [extensions.md](./extensions.md) | Extension catalog and extension-related actions. |
| Migrations | [migrations.md](./migrations.md) | Migration planning, applying, governance, and state changes. |
| Monitoring | [monitoring.md](./monitoring.md) | Health, metrics, operational visibility, and status checks. |
| Notifications | [notifications.md](./notifications.md) | Email/notification lifecycle, delivery, and user notification settings. |
| Query | [query.md](./query.md) | Query running, saved queries, history, and SQL-facing actions. |
| Schema Editor | [schema-editor.md](./schema-editor.md) | Visual schema changes and table/column editing behavior. |
| Schema Intelligence | [schema-intelligence.md](./schema-intelligence.md) | Schema analysis, suggestions, and smart schema helpers. |
| SSE / PubSub / Webhook | [sse-pubsub-webhook.md](./sse-pubsub-webhook.md) | Realtime updates, event delivery, and webhook-style behavior. |
| System | [system.md](./system.md) | App-level health and system routes. |
| Tables | [tables.md](./tables.md) | Table browsing, editing, imports, and row-level work. |
| Teams | [teams.md](./teams.md) | Team/workspace membership and team-level behavior. |
| Users | [users.md](./users.md) | User profile, user state, and account-level behavior. |

## Closed values come from `openapi.json`

A field that carries one of a fixed set of values (a status, kind, role, action, scope, channel and so on) lists that set in `openapi.json` as an enum. Generate the client from that file and switch on the generated type. The domain files describe what each value means and when it appears, not the full list, so a list written here would go stale.

Fields that stay open on purpose (PostgreSQL type names, values recorded on legacy rows, catalog keys, address text, display labels) are listed with their reasons in `tests/test_openapi_closed_strings.py`. See `docs/review/rest-payload-typing-audit.md` for the history and the decisions.

## The rough rule

Keep this folder boring and useful.

A good file here answers:

- what can the frontend do?
- what does the backend promise back?
- what can fail?
- who is allowed to do it?
- what state changes after it happens?

If the answer is vague, the doc is not done yet.

## Domain file template

Use this template at the top of every domain documentation file. It establishes the overview, base URL, auth, headers, and domain-level error codes before individual routes. Copy this into a new domain file and replace the placeholders.

```markdown
# Domain Name Documentation

## Overview

One paragraph describing what this domain does, what state it manages, and what lifecycle it controls.

### Base URL

​```txt
/api/v1/prefix
​```

### Authentication

All routes require `Authorization: Bearer <access_token>`. Note any exceptions (public routes, webhook-only routes, share-link restrictions).

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Error Codes

| Code | HTTP | `field` | `meta` | When |
| --- | --- | --- | --- | --- |
| `error_code` | 400 | `field_name` | `{}` | When this error occurs. |

---
```

After this overview block, document each route using the route template below.

---

## Route documentation template

Use this template when documenting a new route. Every section must be filled in or explicitly marked as not applicable. Copy this into the domain file and replace the placeholders.

```markdown
## METHOD /path

Brief description of what this route does and what state it transitions.

### Frontend intent

Describe when the frontend should call this route and what UI state follows a successful response.

### Authentication

Public / Bearer token required. Note any special header behavior.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `field_name` | type | Yes/No | validation rules | context |

​```json
{
  "field_name": "example_value"
}
​```

### Response

Status: `200`

Describe the response intent and any ambiguity the frontend must not act on.

​```json
{
  "field_name": "example_value"
}
​```

| Field | Type | Notes |
| --- | --- | --- |
| `field_name` | type | what the frontend should know |

### Backend behavior

- What the service does, in order.
- Transaction boundaries, locking, idempotency.
- What is committed before external calls.
- What happens on failure.

### Frontend behavior

- What the frontend should do with the response.
- What to cache, what to refetch.
- How to handle retries.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success case. |
| `400` | Validation failure. |
| `404` | Resource not found or caller not authorized. |

### Error Response Shape

​```json
{
  "detail": {
    "code": "error_code",
    "message": "Human-readable message.",
    "meta": {}
  }
}
​```

### Error Codes

List stable `code` values or note that the frontend must branch on HTTP status only.
```
