# Engineering Principles

## Architectural Priorities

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

## Layer Boundaries

### Transport Layer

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

---

### Domain Layer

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

---

### View Models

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

## Naming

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

## Derived State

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

## Error Philosophy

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

## Capability Blockers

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

## Generics

don't use a generic default to paper over a fixed contract.

```ts
applyAll<T = Migration[]>()  // bad — the return type is not variable
applyAll(): Promise<ApiResult<MigrationApplyAllResult>>  // good
```

generics say "this varies by callsite." if it doesn't vary, it's not a generic — it's just a type. write the type.

---

## Response Shape Variance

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

## Blocker Messages — Domain vs UI

domain layer owns the *why*. view models own the *what to show*.

- domain message: `"3 predecessor migrations are still pending."` — explains the condition
- view model copy: `"Apply all pending first"` — drives the action

don't put button labels in domain logic. don't put condition explanations in the view layer.

if you're unsure: does this copy change when the UI changes? → view model. does it change when the domain rule changes? → domain layer.

---

## API Design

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

## Coupling

Avoid coupling:

- Readiness logic to transport parsing
- UI state to raw API contracts
- Orchestration to networking

Derived logic should depend on normalized semantic structures.

---

## Maintainability Heuristics

Before adding a method, ask:

1. Is this transport, domain, or orchestration?
2. Is the name semantically accurate?
3. Does this hide important control flow?
4. Will this reduce or increase duplicated conditions?
5. Is this optimized for future change?
6. Would another engineer predict this behavior?

---

## Preferred Architecture Style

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

## Golden Rule

> Make illegal states unrepresentable.
> Make workflow state explicit.
> Make orchestration readable from the callsite.

## Critical

- **Explicit error handling**: never use exceptions for expected workflow states
- **Typed state machines**: enforce all valid transitions at compile time
- **Structured blockers**: use objects, not strings, for failure reasons
- **Semantic naming**: avoid `helper`, `utils`, and `manager` prefixes
- **Error naming**: use semantically meaningful names for error codes and types
- **Layer isolation**: keep transport, domain, and view logic strictly separated
- **422 handling**: validate input at the boundary, return structured errors, never throw exceptions. Never throw bad data to the api.
