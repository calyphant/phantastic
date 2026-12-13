---
name: mock-socket-frame-dropped-by-generated-schema
description: A socket frame from the e2e mock reaches the browser but nothing refetches; the generated zod schema refuses one field (entity_id must be 32 hex) and the socket drops it as "invalid" without a console line.
tags: websocket, socket, realtime, e2e, mock, zod, schema, entity_id, invalid frame, invalidation, presence, table_rows_changed, row_lock_claimed
---

## Symptom

An e2e test emits a frame through a mock control (`__mock/tables/hold`, `__mock/tables/write`).
Playwright's `framereceived` shows the frame arriving on the page's socket, the mock reports the
socket open, yet no query refetches: no lock mark appears, a second page never shows the new
value. No error in the browser console.

## Root cause

`parseServerMessage` (`src/lib/api/realtime.ts`) validates every event with the generated
`zWorkspaceEvent`. A frame that fails is `{ kind: "invalid" }`, which the socket reports through
its reporter (Sentry), not the console, and drops. The mock built `entity_id` from the table name
or the key value, but the schema requires 32 hex digits (the server hashes what changed). Every
table frame from the mock was therefore invalid. The unit specs passed because they build frames
with `frame()` and call the invalidator directly, never through `parseServerMessage`.

## Fix

Emit what the contract says. `e2e/mock-api/table-handlers.ts` has `entityOf(...parts)`, an MD5
hex digest of the parts, used for every table frame. To check a frame by hand:
`zWorkspaceEvent.safeParse(frame)` under `pnpm exec tsx --tsconfig tsconfig.json` prints the
failing path.

## Where it recurs

- Any other mock emit (connection, backup, migration events): check the event's zod schema for
  patterns (`entity_id`, ids, enums) before trusting a hand-made frame.
- A spec that asserts a frame "arrived" proves nothing about dispatch; assert the effect (a
  refetch, a mark), as the grid and realtime e2e specs do.
- Promotion frames (`migration_promotion_item_applied`): `data.bundle_checksum` is the raw 64-hex
  digest (`zPromotionItemData`), not the run's `sha256:`-prefixed checksum — the prefixed value
  fails the schema and the apply stalls at "Applying" with no error. The promotion-run socket
  spec's frame carried the prefixed value too and passed, because the fake transport never runs
  `parseServerMessage`.
