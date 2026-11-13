# Generated client migration

Goal (C2): request and response types come from `openapi.json`, not from `src/lib/api/types.ts`.

## State

- Generator, contract and transport are in place: `openapi-ts.config.ts`, `openapi.json`,
  `src/lib/api/generated`, `src/lib/api/transport.ts` (one auth retry, `toApiResult`, `bearer`).
- Migrated: `billing.listProducts`, `getProduct`, `listPlans`. Moving them exposed a real drift:
  the hand-written `BillingPlan.limits` was `Record<string, number>` and the contract says
  `{ [key]: unknown }`. `numericPlanLimits` is the single adapter.
- Not migrated: everything else. The hand-written `types.ts` is still 5.7k lines.

## What decides the order

`plan/api/openapi-coverage.md` lists, per tag, how many routes have a typed 2xx response. A route
without one generates `unknown`, so migrating it removes a type and adds nothing. Today 221 of 404
routes are typed. Admin (43 of 47), tables (24 of 24), monitoring (19 of 21), notifications (8 of
10) and query (9 of 11) are almost entirely untyped: the backend needs `response_model` on those
before they can move.

Order, by typed routes available and risk:

1. billing (44 of 44), then the rest of billing's reads and writes
2. migrations (62 of 66)
3. connections (13 of 14), auth (9 of 12), users (9 of 11)
4. teams (8 of 23), backups (13 of 29), schema-editor (38 of 58), schema-intelligence, extensions
5. admin, tables, monitoring, query, notifications, system: after the backend types them

## Per domain, done when

- Every typed route in the domain calls the generated SDK through `toApiResult`.
- Its hand-written request and response types are deleted, and `pnpm check` shows no new errors.
- The `scripts/test-<domain>-*-contract.mjs` files that regex-matched the old source are deleted,
  and the behaviour worth keeping is a test through a fake `fetch`.
- Multipart routes (`/backups/import`, `/schema/{id}/diff-against-calyph`, `/users/me/avatar`)
  and streams stay hand-written.

## Backend asks

- `response_model` on the untyped routes (list in `openapi-coverage.md`).
- Readable `operationId`s. FastAPI's default makes SDK names such as
  `getBackupHealthApiV1BackupsConnectionIdBackupIdHealthGet`. A `generate_unique_id_function`
  that returns `<tag>_<name>` would halve their length.
