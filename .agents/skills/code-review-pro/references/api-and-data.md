# Lens: API and data

Rules: C2 to C4, C14, C34, A2, A10, A12. Skill: `api-client` once present, until then `frontend-api-alignment`.

Check:
- A new or changed wire type is generated from `openapi.json` (or, until generation lands, matches it field for field). Compare against the schema, not the doc, when they disagree (C2).
- Request functions are thin: no UI policy, no hidden retries, no conditional execution (A2, A12).
- Response shape variance is absorbed by one named adapter (A10).
- Every expected status is listed; an unexpected one becomes a typed error, not a crash.
- Mutations carry an idempotency key where the doc says so, and are not retried blindly (C14).
- Contract script added or updated for the route; `src/docs/api/<domain>.md` updated (C34, C35).
- Server data is held once (C3): a `$state` copy of a query result is a finding.
