---
name: superseded-lock-claim-orphans-hold
description: a row shows as being edited by you for 30 seconds after you moved on, or you edit row A while holding B's lock → a claim answered after a later claim was dropped without a release, and its caller read the newer claim's state as its own
tags: lock, claim, generation, race, row lock, presence, orphan, superseded, D12
---

**Symptom.** Double-clicking a cell in row A and then quickly in row B left other members seeing "being edited" on A for about 30 seconds. Depending on which answer came first, the inline editor could open on A while the lock held was B's, and saving A released B.

**Root cause.** `createRowLock().claim` (`src/lib/features/tables/row-lock.svelte.ts`) bumps a `generation` counter so an old answer never lands on a new claim. On a stale answer it returned early with `state`, which by then was the newer claim's state. Two things went wrong. The server had granted the old hold, and nothing released it, so it stood until its TTL. And the caller (`claimFor` in `TableEditor.svelte`) got back `claiming` or `held` and took it as success for its own row.

**Fix.** A claim answered after it was superseded sends `releaseLock` for the `pk_value` it was given and returns `{ kind: "superseded" }`; `claimFor` treats that as not claimed. Covered by `row-lock.svelte.spec.ts`.

**Where it recurs.** Any "latest wins" guard (a generation counter, an AbortController, a serial) placed in front of a request that acquires something on the server: a stale success must give back what it acquired. A stale answer must never return the shared current state to the caller, because that caller then thinks it won.
