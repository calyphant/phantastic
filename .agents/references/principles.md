# Governing Principles

> Calyphant console (repo `phantastic`): a SvelteKit and Svelte 5 app on Cloudflare that lets people
> run PostgreSQL workspaces: connections, schema editing, queries, migrations with series,
> approvals and apply windows, backups, monitoring, AI, billing and a staff admin area. It is a
> client of the Calyphant API and holds no business truth of its own. This file is the frontend
> half of the backend's `principles.md` and constrains every frontend decision.

## Source of governance

This file is the source of governance for the frontend. When it and another document disagree,
this file wins and the other document is corrected.

1. `principles.md` (this file): what is governed.
2. `AGENTS.md` (also `CLAUDE.md`): how this repo is built and run, in service of the rules here.
3. `.agents/skills/*` (also `.claude/skills/*`): how to carry out a kind of task, in service of both.
4. Code comments, `src/docs/*` and `plan/*`: detail, never authority.

Every rule has an ID so a review, a commit or a plan can cite it: `F` first principles, `D` decision
order, `C` constraints, `A` architecture. The Mathematical, Physics-Inspired and Systems rules keep
the backend's numbers and are cited by section letter and number: `M1` to `M25`, `P26` to `P50`,
`S51` to `S60`. A finding that cites an ID that does not exist is advice, not a violation: add the
rule here first. A rule that is only written down is incomplete: it is enforced when a runtime
guard or a test says so (C35).

The backend keeps its own copy. Where the same idea appears in both (workspace scope, idempotency,
confirmation tokens, stale epochs, audit), the rule below is the frontend half of it. Everything
from `## Mathematical Rules` down is identical to the backend file and must stay so: change it
there first, then copy it here byte for byte. Never weaken a backend rule in this file.

---

## Calyphant Console First Principles

These are the backend's first principles seen from the frontend. Where the console adds a
principle of its own it is marked as such.

### F1. Visual-First Execution

Every core operation is completable through the interface alone. A user never has to leave the
console, write a command or call the API to finish a job.

### F2. SQL Is Optional, Never Mandatory

The query editor, raw SQL migrations and SQL previews serve power users, debugging and bulk work.
No workflow, empty state or error message sends a user to SQL as the only way forward.

### F3. One Capability, Multiple Surfaces

A capability is defined once, with its blockers, and raised from whichever surface fits: page,
panel, dialog, command or AI action. Surfaces differ in ergonomics and never in truth. A surface
that can be raised from more than one domain is owned by no page.

### F4. Safety Before Speed of Exposure

A control ships only when permissions, validation, confirmation and the failure path behind it are
explicit. A fast UI that can send a destructive request unguarded is a failed feature.

### F5. State Must Be Legible

Every operation shows where it is: idle, running, blocked, pending approval, applied, failed, with
the reason and the next step. A user never has to guess whether something happened.

### F6. Progressive Power

Beginners get simple, guided flows. Advanced workflows are composable and layered on top. Power is
opt-in and never forced at first contact.

### F7. Deterministic Core, Flexible Interaction

Workflow rules are pure functions over typed state, testable without a browser. The interaction
around them (panels, drag, keyboard, canvas) is free to vary.

### F8. Explainability as a Product Feature

When something cannot happen or has happened, say why in plain language and with structure: which
rule applied, which input drove it. The domain layer explains the condition and the view says what
to do about it (A11).

### F9. Defaults That Prevent Footguns

The default path is the safe path: read-only until a write is asked for, preview before apply, one
workspace in scope, destructive actions behind the confirmation the backend names. Unsafe actions
need explicit intent.

### F10. Instrumentation Is Part of the Product

Audit views, diagnostics, failure signals and honest error states are product surfaces. A failure
that disappears from the screen and from observability is a defect.

### F11. The Backend Decides (console principle)

Risk, conflicts, blockers, confirmations, migration identity, epochs, SQL generation, billing state
and permissions come from the API. The UI shows them and asks for the next step. It never invents
them. The contract is `openapi.json`; the UI has no side channel.

### F12. Accessibility and Performance Are Product Surfaces (console principle)

A dialog without a focus trap, a table that freezes at 50k rows or a stream that leaks listeners is
a broken feature, not polish.

---

## Calyphant Console Constraints

There is no great system without constraints. Constraints are deliberate calculations that protect
data, tenancy, task completion and operator trust. `AGENTS.md`, the skills and `src/docs/api` are
where they are applied; this list must change with them.

### Contract and truth

- **C1.** The backend is the only authority for schema risk, conflicts, blockers, confirmations,
  migration identity, epochs and generated SQL. The client never invents, infers or overrides
  them. Schema-changing paths are backend-authoritative end to end.
- **C2.** `openapi.json` is the wire contract. Request and response types come from it; do not hand
  write a wire type for a route it describes. Behaviour the schema cannot say (reasons, error
  codes, side effects) lives in `src/docs/api/*.md`. When the two disagree on a shape, the schema
  wins and the doc is reported stale.
- **C3.** No split brain: the status, count or state shown anywhere is the API's value. One copy of
  server data lives in the query layer or a single state module; no `$state` mirror of it.
- **C4.** No legacy compatibility debt. When a contract tightens, update every in-repo caller in the
  same change. A wire quirk that cannot go away is isolated at the narrow wire boundary and never
  exposed as a preferred frontend API (`stripLegacySaveAsMigration`, `save_as_migration` and
  `apply_mode` are the live example).

### Access, session and privacy

- **C5.** Token scope is part of the route. Account routes reject workspace tokens and workspace
  routes reject account tokens (hard 403). A request carries the token its route needs, a retry is
  pinned to the token the refresh minted, and a workspace token is never reused against another
  workspace.
- **C6.** Refresh is attempted once. `Token has been revoked.` and `Refresh token has been
  revoked.` mean full re-login, never a refresh loop. Parallel requests share one refresh.
- **C7.** Fail closed. A guard that cannot decide denies. Hiding a control is never authorisation:
  the API decides and the UI shows why. Staff routes need an account-scoped token plus the platform
  role, on a surface separate from the workspace.
- **C8.** Secrets never reach logs, URLs, error messages, analytics or Sentry: tokens, refresh
  tokens, API keys (shown once, at creation), connection strings and database passwords.
- **C9.** Customer data is data: SQL text, result rows, table contents and AI prompts never leave
  the browser except to the API, and are scrubbed from Sentry events and breadcrumbs.
- **C10.** Tokens belong in cookies the server sets with `Secure` and `SameSite`, and
  `httpOnly` wherever browser code does not have to read them. New code never writes a token to
  `localStorage`, `sessionStorage`, a URL or a log. (Known gap: the current cookies are not
  `httpOnly` because browser code reads them; closing it is a planned change, not a licence for new
  exposure.)
- **C11.** Credential failures use one message for every cause. No account enumeration.
- **C42.** A machine credential never exceeds its owner. The API key form requests an explicit
  scope (read, write, admin) and defaults to read. The scope is a ceiling the backend enforces on
  every use as the lower of the scope and the owner's live workspace role (`users.md`, "API key
  scope"), so the form may offer every scope but must show, for the user's own role, what each
  scope will act as. It never implies that a scope grants more than that role.

### Mutations and workflows

- **C12.** Every mutation path is guarded against duplicate submit, stale state, read-only or
  permission state and backend-declared blockers, and shows a visible failure mode.
- **C13.** Expected workflow states (pending approval, blocked, validation incomplete, outside the
  apply window) are typed values, never exceptions (A7). Exceptions are for transport failures and
  impossible states.
- **C14.** No blind retry of a mutation. Only requests the API documents as idempotent may be
  retried, and only once.
- **C15.** A cancel that does nothing is a lie. An `AbortSignal` that enters a UI state machine
  reaches the `fetch` call. A dismiss that cannot cancel the flight keeps the surface locked and
  says so.
- **C16.** Every poll has a bound (attempts or deadline), a teardown and a visible timeout state.
- **C17.** Schema changes go preview, then confirm, then apply, with the confirmation and the
  `apply_mode` the backend names. The client does not skip a stage or build its own migration
  identity.
- **C44.** A stale schema epoch blocks migration creation and apply until it is reconciled. The UI
  re-previews after an epoch change and never applies across one.
- **C45.** Locks and apply windows are shown as the backend reports them, with their expiry. No
  apply control is offered while a lock is held or the window is closed, and a lock that lapses
  mid-flow is surfaced, not retried silently.
- **C48.** Raw SQL migration risk comes from the backend's classification. SQL the backend could
  not parse is shown as risky, never as normal.
- **C49.** Retriable operations carry an idempotency key generated once per submission in `src/lib/api`, stable
  across a double click and a retry of the same intent.

### Every path to a target database

- **C40.** Every path that can reach a target database (visual editor, raw SQL migrations, query
  editor, row editor, import, restore) passes through the same role, scope, writability and
  confirmation gates in the UI as in the API. A path without a gate is a bypass.
- **C41.** A non-read statement from the query editor sends the single-use confirmation token bound
  to the exact SQL the user sees; editing the SQL discards the token. A destructive row write sends
  the token issued by its own preview, never a bare `confirmed` flag.
- **C43.** Facts Calyphant could not read (RLS flags, grants, catalogs) are shown as unknown, never
  as off or empty.
- **C46.** A restore is refused up front, in the UI, when the connected role cannot write, with the
  reason. A failed restore shows its dead-letter record rather than disappearing.

### Streams and lifecycle

- **C18.** Every subscription (SSE, WebSocket, pubsub, poller) has scope filtering by workspace and
  connection, duplicate-listener protection, bounded reconnect with backoff and teardown on destroy.
- **C19.** Teardown code is SSR-safe. `onDestroy` also runs on the server, so touching `document`,
  `window` or starting a fetch at construction time is guarded.

### Rendering and runtime

- **C20.** Svelte 5 runes only. No stores, `$:`, `export let` or `on:` directives. `$effect` is for
  the outside world (DOM, timers, observers, third-party widgets), never to copy state, and never
  writes the state it reads.
- **C21.** Never name a local `state`, `derived`, `effect` or `props`: it shadows the rune.
- **C22.** Server code runs on Workers (workerd). Only APIs available under `nodejs_compat`; no
  Node-only libraries in server code; keep the server bundle small.
- **C23.** No module-level mutable state on the server: a server module serves every visitor.

### Product, interaction and UI

- **C37.** Visual-first is mandatory: every core operation is executable through the UI, and SQL
  stays optional. No empty state, error or flow ends at "write a query".
- **C38.** No split brain across surfaces: the page, the command palette, the AI action and any
  shared link call the same operation with the same gates and show the same result.
- **C39.** Unsafe actions require explicit intent and confirmation, and leave a trace the user can
  find in the audit view. The client never forges, hides or edits audit data.
- **C24.** Every async view handles loading, empty, success, warning, blocked and error. No
  affordance ships without the state, API behaviour and failure path behind it.
- **C25.** Dialogs trap and restore focus, close on Esc and overlay unless a flight is running, and
  say why they cannot close. A portaled menu stacks above the highest overlay it can open from.
- **C26.** Timestamps and durations go through the shared formatter, never a raw ISO string.
- **C27.** Colour, spacing and type come from tokens in `src/routes/layout.css`, not raw values. One primitive
  stack: bits-ui through shadcn-svelte. Dark mode is supported wherever light mode is.
- **C28.** Large result sets and tables are virtualised and bounded. A view never renders an
  unbounded list.
- **C29.** Interactive elements are keyboard reachable, labelled, and not colour-only.

### Code, tests and operations

- **C30.** Layers are separate: transport, domain, view model (A2 to A4). A transport function never
  holds UI policy.
- **C31.** Import from `#lib` (SvelteKit 3 removed `$lib`). Prettier formats (double quotes, semicolons); ESLint and
  `svelte-check` must pass.
- **C32.** Public build config is `VITE_*` read one key at a time through `import.meta.env` (typed in `src/env.d.ts`), so a missing value disables a feature instead of failing the build. Never pass the whole env to
  anything.
- **C33.** Comments explain why, never what, and move with their code.
- **C34.** A route change updates `src/docs/api` and, once generated, `openapi.json` and the client
  in the same change.
- **C35.** A rule is enforced when a test or guard proves it. A bug fix starts with a failing test.
  Contract behaviour is covered by the scripted contract checks or their generated-client
  replacement. New constraints are incomplete until encoded in both a runtime guard and a test.
- **C36.** A bug whose root cause was not obvious, or that recurred, gets an entry in the solution
  archive.
- **C47.** Failures stay observable: an error that the UI swallows is reported (Sentry, scrubbed per
  C9) and shown with a way to retry or escalate. Fire-and-forget calls are tracked so their
  failures are not lost.
- **C50.** A warning is a defect, not noise. A cracked wheel that still turns is still cracked: the
  build passing does not mean it is right. Every warning from the compiler, linter, bundler, test
  runner or browser console is fixed at its cause or, when it truly is outside the code, suppressed
  at one named place with the reason. "It still works" is never the reason.

---

## Decision Order

When trade-offs conflict, decisions are made in this strict order, the same order the backend uses:

1. **Protect data correctness and state integrity first.**
   - Never ship speed, convenience or aesthetics at the cost of corrupting domain truth or a
     user's database.
   - A destructive request without its backend-declared confirmation, a write sent to the wrong
     connection or workspace, or an exposed credential outranks everything.

2. **Protect user safety and authorization boundaries second.**
   - Fail closed on access uncertainty.
   - Token scope, workspace isolation, admin separation and what leaves the browser (logs, Sentry,
     URLs) come before convenience.

3. **Protect visual-first task completion third.**
   - Core outcomes stay fully achievable through the UI. Every state has a way forward.

4. **Protect reliability and operability fourth.**
   - Cancellation, bounded retries and polling, stream teardown, recovery after a stale session,
     clear failure modes.

5. **Optimize performance and cost fifth.**
   - Bundle size, Workers limits, virtualised rendering, request volume. Apply the mathematical and
     physics-inspired rules below without violating higher-order constraints.

6. **Optimize elegance and local developer convenience last.**
   - Naming, symmetry, fewer lines. If a cleaner abstraction weakens a constraint, the abstraction
     is wrong.

Tie-breaker rule: when two options appear equivalent, choose the option that reduces irreversible
risk and increases inspectability of system behavior. The shorthand `D1` to `D6` cites these.

---

## Architecture Rules

### A1. Architectural Priorities

Prioritize:

1. Explicit domain modeling
2. Separation of concerns
3. Semantic clarity
4. Composability
5. Long-term maintainability
6. Predictable orchestration
7. Thin transport layers

Avoid optimizing for:

- Minimal LOC
- Clever abstractions
- Convenience wrappers
- Hidden control flow
- Premature generalization

---

### A2. Transport Layer

Transport/API clients should:

- Perform requests
- Serialize/deserialize
- Expose typed responses
- Remain side-effect-light
- Avoid orchestration decisions
- Avoid business-rule enforcement

Transport methods should not:

- Throw for expected state transitions
- Contain UI policy
- Infer workflow progression
- Hide conditional execution

**Good:**

```ts
importChunk()
getTable()
```

**Bad:**

```ts
importChunkWhenReady()
createTableIfMissing()
```

### A3. Domain Layer

Domain utilities should:

- Encode business rules
- Derive semantic state
- Expose capability checks
- Centralize workflow logic

**Prefer:**

```ts
canSendImportChunks(response)
schemaChangesRequired
```

**Over:** repeated inline conditional logic.

### A4. View Models

Prefer explicit view models over leaking transport DTOs.

Transform:

- `snake_case` → `camelCase`
- Transport-centric naming → semantic naming
- Raw statuses → derived capabilities

**Good:**

```ts
{
  schemaChangesRequired: true,
  hasBlockingRequiredSchemaChanges: false
}
```

**Bad:**

```ts
{
  required_schema_changes: [...],
  can_send_chunks: false
}
```

View models should answer **"What should the UI/orchestrator know?"** — not **"What did the backend return?"**

---

### A5. Naming

Names must reflect responsibility.

**Use:**

- `toXViewModel`
- `buildX`
- `deriveX`
- `isX`
- `canX`

**Avoid misleading names:**

- `normalizeX` for business logic
- `helper`
- `utils`
- `manager`

Boolean names must read semantically:

- `canSendImportChunks`
- `hasBlockingRequiredSchemaChanges`

---

### A6. Derived State

Prefer centralized derived state over repeated conditional logic.

**Good:**

```ts
schemaChangesRequired
```

**Bad:**

```ts
status === "schema_changes_required" || blockingChanges.length > 0
```

Never duplicate orchestration conditions across the codebase.

Status-to-state mappings must be exhaustive. if the backend adds a new status and nothing breaks at compile time, the mapping is wrong. unknown statuses must produce a typed fallback — never silent omission.

**bad:**

```ts
if (status === "applied") { ... }
if (status === "blocked") { ... }
// new status added by backend → silently falls through, produces nothing
```

**good:**

```ts
switch (status) {
  case "applied": ...
  case "blocked": ...
  default:
    blockers.push({ code: "unknown_backend_status", label: "Unknown status" })
}
```

---

### A7. Error Philosophy

Do not use exceptions for expected workflow states.

Expected states — not ready, pending approval, validation incomplete, blocked migration — should be represented as:

- Typed state
- Discriminated unions
- Booleans
- View models

Exceptions are for:

- Invariant violations
- Transport failures
- Impossible states

---

### A8. Capability Blockers

when something can't happen, say why — with structure, not a string.

a `string[]` of failure codes is not enough. it can't carry context, can't carry UI copy, can't be extended without a parallel mapping somewhere else.

blockers must be objects:

```ts
{ code: "apply_order_blocked", label: "Apply predecessors first", message: "3 predecessors still pending." }
```

minimum required fields: `code` + `label`. `message` when the reason needs elaboration.

**bad:**

```ts
blockers: MigrationFailureKind[]  // just strings, useless to UI
```

**good:**

```ts
blockers: SchemaChangeNextAction[]  // structured, renderable, extensible
```

`new Set()` dedup on a string array is a smell that your type is wrong. fix the type.

---

### A9. Generics

don't use a generic default to paper over a fixed contract.

```ts
applyAll<T = Migration[]>()  // bad — the return type is not variable
applyAll(): Promise<ApiResult<MigrationApplyAllResult>>  // good
```

generics say "this varies by callsite." if it doesn't vary, it's not a generic — it's just a type. write the type.

---

### A10. Response Shape Variance

backends sometimes return inconsistent shapes for the same conceptual thing. that variance belongs in one place.

write one adapter function. callsites never do conditional property access to figure out which shape they got.

**bad:**

```ts
const migration = result.migration ?? result.updated_migration ?? result.migration_record  // everywhere
```

**good:**

```ts
migrationFromApplyResult(result)  // one function, one place
```

if the backend is inconsistent, own that inconsistency explicitly in a named adapter. don't spread it.

---

### A11. Blocker Messages: Domain vs UI

domain layer owns the *why*. view models own the *what to show*.

- domain message: `"3 predecessor migrations are still pending."` — explains the condition
- view model copy: `"Apply all pending first"` — drives the action

don't put button labels in domain logic. don't put condition explanations in the view layer.

if you're unsure: does this copy change when the UI changes? → view model. does it change when the domain rule changes? → domain layer.

---

### A12. API Design

**Prefer:**

- Composable primitives
- Explicit orchestration
- Inspectable state

**Over:**

- Magic convenience wrappers
- Hidden retries
- Implicit sequencing

**Good:**

```ts
if (api.canSendImportChunks(init)) {
  await api.importChunk(...)
}
```

**Bad:**

```ts
await api.importChunkWhenReady(...)
```

---

### A13. Coupling

Avoid coupling:

- Readiness logic to transport parsing
- UI state to raw API contracts
- Orchestration to networking

Derived logic should depend on normalized semantic structures.

---

### A14. Maintainability Heuristics

Before adding a method, ask:

1. Is this transport, domain, or orchestration?
2. Is the name semantically accurate?
3. Does this hide important control flow?
4. Will this reduce or increase duplicated conditions?
5. Is this optimized for future change?
6. Would another engineer predict this behavior?

---

### A15. Preferred Architecture Style

**Favor:**

- Explicit state machines
- Derived view models
- Functional transformation
- Declarative orchestration
- Semantic naming
- Deterministic flows

**Avoid:**

- God helpers
- Smart API clients
- Hidden orchestration
- Mixed abstraction layers
- Ambiguous normalization functions

---

### A16. Golden Rule

> Make illegal states unrepresentable.
> Make workflow state explicit.
> Make orchestration readable from the callsite.

### A17. Critical Checklist

- **Explicit error handling**: never use exceptions for expected workflow states
- **Typed state machines**: enforce all valid transitions at compile time
- **Structured blockers**: use objects, not strings, for failure reasons
- **Semantic naming**: avoid `helper`, `utils`, and `manager` prefixes
- **Error naming**: use semantically meaningful names for error codes and types
- **Layer isolation**: keep transport, domain, and view logic strictly separated
- **422 handling**: validate input at the boundary, return structured errors, never throw exceptions. Never throw bad data to the api.

---

## Mathematical Rules

### 1. Deduplication (Set Theory)

Never store or process the same piece of data twice. If something already exists, reference it — don't copy it. Duplicates waste memory and processing time.

### 2. Lazy Evaluation (Deferred Computation)

Don't calculate something until you actually need the result. Doing work upfront that might never be used is pure waste.

### 3. Memoization (Caching Known Results)

If you've already solved a problem once, remember the answer. Never solve the same problem twice — look it up instead.

### 4. Divide and Conquer

Break large problems into smaller independent pieces and solve each piece separately. Smaller problems are faster to solve and easier to parallelize.

### 5. Amortization (Spreading Cost)

Spread expensive operations over time instead of doing them all at once. A little cost paid regularly is better than one massive cost paid suddenly.

### 6. Approximation (Good Enough is Often Perfect)

You don't always need the exact answer. A result that is 99% accurate but 10x faster is often the better engineering choice.

### 7. Compression (Information Density)

Represent the same information using fewer bits. Less data to move means faster transmission and lower memory usage.

### 8. Elimination of Redundancy

Any step in a process that doesn't change the output should be removed. Every unnecessary instruction is time stolen from the user.

### 9. Indexing (Pre-organized Lookup)

Organize your data in advance so that finding things later is instant. Searching through everything every time is exponentially expensive.

### 10. Locality of Reference

Keep data that is used together stored together. Accessing nearby memory is dramatically faster than jumping around randomly.

### 11. Asymptotic Complexity (Big-O Thinking)

The way your algorithm scales matters more than how fast it runs today. An algorithm that gets exponentially slower as data grows will eventually destroy performance no matter how fast the hardware is.

### 12. Logarithmic Reduction

Instead of checking every item one by one, structure your search so that each step cuts the remaining work in half. Doubling your data should add only one extra step, not double the work.

### 13. Sparse Representation

If most of your data is empty or zero, don't store the empty parts. Only store what actually has a value and reconstruct the rest on demand.

### 14. Probability and Sampling

You often don't need to analyze all the data — a well-chosen sample gives you the same answer. Bloom filters, HyperLogLog, and probabilistic counters are built on this idea.

### 15. Modular Arithmetic (Hashing)

Map large, complex keys to small fixed-size buckets using a formula. This turns expensive searches into instant direct lookups.

### 16. Graph Shortest Path

When navigating dependencies, execution order, or network hops, always find the minimum-cost route. Traversing unnecessary nodes wastes time.

### 17. Matrix Sparsity

When representing relationships between many things, most pairs have no relationship. Store only the connections that exist, not all the ones that don't.

### 18. Fixed-Point Convergence

Instead of recalculating something from scratch every time, start from the last known result and iterate toward the answer. Convergence is almost always faster than starting over.

### 19. Normalization

Store each fact in exactly one place. If a piece of data lives in five places and one changes, you now have four lies in your system. One source of truth always wins.

### 20. Order of Operations

The sequence in which you perform steps drastically affects performance. Filter before sorting, sort before joining, and join before aggregating — always reduce the dataset as early as possible.

### 21. Symmetry Breaking

When two paths are equivalent, pick one rule and always follow it. Indecision and branching at runtime wastes cycles. Conventions eliminate choices.

### 22. Dimensional Reduction

If you can solve a problem in fewer dimensions without losing meaningful information, do it. Strip every axis of complexity that doesn't affect the answer.

### 23. Monotonic Functions

Design systems where things only move in one direction — version numbers only go up, logs only append, states only forward. Reversibility is expensive.

### 24. Idempotency

Performing the same operation twice should produce the same result as doing it once. This makes retries safe, caching trivial, and systems predictable.

### 25. Invariant Preservation

Define rules that must always be true and enforce them at the boundary, not scattered throughout the code. Checking invariants deep inside logic multiplies cost.

---

## Physics-Inspired Rules

### 26. Conservation of Energy (Do Less Work)

Every operation costs energy — CPU cycles, memory reads, network bytes. Treat computation like a limited resource and spend it wisely.

### 27. Least Action Principle

Nature always takes the path requiring the least effort. Your code should too — always find the shortest logical path to the result.

### 28. Entropy (Disorder Costs)

Disorganized systems degrade over time and become expensive to operate. Structured, clean data and code stays fast longer.

### 29. Parallelism (Force Multiplication)

Just as physical forces can act simultaneously, independent tasks should run at the same time, not one after another.

### 30. Pipeline Principle (Assembly Line)

While one task is being processed, the next one should already be loading. Never let a worker sit idle waiting for the previous step to finish.

### 31. Resonance / Batching

Group similar operations together and execute them at the same time. Context-switching between different types of work is expensive — batch work by type.

### 32. Thermal Throttling (Avoid Overload)

A system pushed past its limits slows everything down to protect itself. Design so that peak load never saturates the system — leave headroom.

### 33. Signal-to-Noise Ratio

Only transmit and process what is meaningful. Every byte of irrelevant data you send or store dilutes performance and wastes capacity.

### 34. Impedance Matching (Eliminate Bottlenecks)

A system is only as fast as its slowest part. Find the constraint — the narrowest pipe — and widen it before optimizing anything else.

### 35. Gravity (Pull, Don't Push)

Bring computation close to the data, not the other way around. Moving large data across a network is expensive — move the logic instead.

### 36. Newton's First Law (Inertia)

A system at rest tends to stay at rest. Don't wake up processes, threads, or services unless there is actual work to do. Idle spinning wastes everything.

### 37. Newton's Third Law (Every Action Has a Reaction)

Every network call, every lock, every write has a cost that comes back to you. Design with the assumption that every action will have a measurable counter-effect.

### 38. Pressure Equalization

Work should flow toward where there is capacity, not pile up behind a single point. Load balancing is just pressure seeking equilibrium.

### 39. Capacitance (Buffering)

Absorb sudden bursts by storing them temporarily instead of processing them instantly. Queues and buffers are the electrical capacitors of software.

### 40. Resistance (Latency Is Friction)

Every layer you add — a proxy, a wrapper, a middleware — adds resistance. Each one slows the signal down. Only add layers that earn their cost.

### 41. Superposition (Concurrent Non-Interference)

Independent operations should be able to run simultaneously without affecting each other. Shared mutable state is what prevents superposition and destroys concurrency.

### 42. Wave Interference (Avoiding Thundering Herd)

When many things are synchronized to wake up at the same moment, they collide and destroy performance. Introduce random jitter to desynchronize them.

### 43. Diffusion (Data Locality Over Time)

Frequently accessed data naturally migrates toward faster storage layers — CPU cache, RAM, SSD. Design your access patterns to work with this, not against it.

### 44. Half-Life (Data Expiry)

Not all data stays relevant forever. Stale data that is never evicted wastes space and eventually serves wrong answers. Everything cached should have a decay rule.

### 45. Phase Transitions (Know Your Thresholds)

Systems don't degrade gradually — they collapse suddenly at a threshold, just like water turning to ice. Know your limits before you hit them, not after.

### 46. Bernoulli's Principle (Fast Paths Stay Open)

The more you narrow a pipeline for critical fast paths, the more pressure builds. Keep your hot paths wide, clean, and unobstructed by secondary logic.

### 47. Refraction (Context Switching)

When a signal crosses boundaries — threads, processes, machines — it bends and slows. Minimize the number of context switches your hot path crosses.

### 48. Quantum Tunneling (Zero-Copy)

The fastest way to move data is to not move it at all. Pass a pointer, a reference, a handle. Let the reader come to the data instead of shipping the data to the reader.

### 49. Doppler Effect (Backpressure)

If a consumer is slower than a producer, the gap grows. The system must signal the producer to slow down before the buffer overflows. Backpressure is how fast systems stay stable.

### 50. Second Law of Thermodynamics (Complexity Only Grows)

Left unattended, systems become more complex, slower, and more disordered over time. Performance must be actively maintained — it does not preserve itself.

---

## Systems & Architecture Rules

### 51. Separation of Concerns

Fast paths and slow paths should never share the same code, thread, or process. Mixing them forces the fast path to inherit the cost of the slow one.

### 52. Fail Fast

Detect and reject bad input at the earliest possible moment. The deeper an error travels into a system before being caught, the more work gets thrown away.

### 53. Precomputation

Anything that can be calculated at build time or startup should never be calculated at runtime. Move work left in time whenever possible.

### 54. Pull Over Push

Let consumers request data when they are ready rather than having producers force it on them. Push overwhelms slow consumers; pull naturally regulates flow.

### 55. Immutability

Data that cannot change can be safely shared, cached, and parallelized without locks. Mutability is the root cause of most concurrency overhead.

### 56. Statelessness

A component that holds no state can be replicated infinitely and horizontally. State is what makes scaling hard. Eliminate it where you can, isolate it where you can't.

### 57. Event-Driven Over Polling

Never check whether something has happened — wait to be told. Polling burns CPU continuously; events wake the system only when there is real work.

### 58. Tiered Storage

Not all data deserves the same speed of storage. Put hot data in fast memory, warm data on fast disk, cold data in cheap storage. Paying for speed you don't need is waste.

### 59. Bulkhead Pattern

Isolate failures so they cannot cascade. A slow or broken subsystem should never be able to drag down unrelated parts of the system.

### 60. Mechanical Sympathy

Understand the hardware your software runs on. Code written with awareness of CPU cache lines, branch predictors, and memory buses outperforms code that ignores them, even if both are logically identical.

---

## The Unified Philosophy

Performance is not a feature you add — it is a property you preserve.
Every decision you make either spends or saves compute, memory, and time.
The rules above are simply ways of seeing where that spending is happening so you can stop paying for things you don't need.

The Master Rule: Everything is a trade-off between time, space, and complexity.
Every optimization rule above trades one of these for another.
Understanding which resource is your actual bottleneck tells you which rules to apply first.
