---
name: code-comments-and-docstrings
description: >
  Write, preserve, update, and delete code comments and docstrings. Use for any
  task involving comments: new code, modifications, reviews, refactors, or
  requests like "add comments", "document this", "write docstrings". Comments
  explain why, never what. Never delete a comment without a reason. Always
  update comments when the code they describe changes.
---

# Code Comments and Docstrings

Comments record the human reasoning behind code: the constraint, tradeoff,
invariant, or failure mode that the code itself cannot show. A comment that
restates the code is noise.

## Existing comments

| Situation | Action |
|---|---|
| Still accurate | Preserve exactly |
| Now misleading | Update to match the new behavior |
| Refers to deleted code | Delete with the code |
| Restates the code | Delete |

- Never silently delete a comment. Valid reasons: the code now makes the point,
  or the decision no longer applies (say so in the commit). "Looks cleaner" is
  not a reason.
- Never reword a comment without understanding what it warns about.
- Comments move with their code during moves, renames, splits, and refactors.
- Touch the code, check its comments. An inaccurate comment is a bug.

## Filter: write a comment only if all are true

1. It tells the reader something the code cannot (names and types don't count).
2. Removing it would cost a reader real understanding (more than ~30 seconds
   of reading surrounding code).
3. It is true now.

```ts
// Bad: restates the code
const count = users.length; // get the count of users

// Good: adds what the code can't say
const count = users.length; // includes soft-deleted users, caller must filter
```

## What warrants a comment

- **Non-obvious decisions**: code that looks wrong or inefficient but is correct.
- **Invariants** not enforced by types or assertions.
- **Hidden dependencies**: what silently breaks if this line changes.
- **Workarounds** for bugs or limits in a dependency or platform. Name the
  condition for removal.
- **Non-obvious performance choices**, with the measurement if known.
- **Security-critical behavior** whose removal is not obviously harmful.
- **Public interfaces**: a docstring on every exported function, class, or
  module that other code consumes. Internals don't need one.

```ts
// Delay is intentional: the DOM needs one tick to render before we measure.
// requestAnimationFrame alone is not enough; tested on Safari 16.
await new Promise((resolve) => setTimeout(resolve, 0));

// Must match the key set in hooks.server.ts. A mismatch fails silently
// and treats every request as anonymous.
const SESSION_KEY = 'session';
```

## What never warrants a comment

- Restating the code or narrating steps ("Step 1: fetch the user").
- Describing a type the type system already declares.
- Commented-out code. Delete it; version control remembers.
- Vague TODOs ("fix later", "optimize"). A kept TODO states the action and why
  it was deferred.
- Anything written to look thorough rather than to communicate.

## Docstrings

A docstring documents the contract for the caller, not the implementation.

- One sentence summary, then at most three or four sentences of body. Longer
  means the function does too much: split it.
- Cover only what the signature can't: non-obvious parameters, return shape,
  thrown errors and when, preconditions, side effects.
- Use the language's native format (JSDoc/TSDoc for TypeScript, `"""` for
  Python).

```ts
/**
 * Add an item to the cart, merging with an existing line for the same variant.
 *
 * Throws StockError if the requested quantity exceeds stock at call time.
 * Does not reserve stock; reservation happens at checkout.
 */
export async function addToCart(variantId: string, quantity: number): Promise<Cart>
```

## Density by context

- **High**: auth and token handling, concurrency, workarounds, external
  invariants (wire formats, platform quirks), public APIs.
- **Medium**: business rules (non-obvious ones only), complex queries,
  non-obvious config.
- **Low or none**: CRUD, type definitions, getters, trivial transforms, tests
  (test names document intent).

## Checklist before shipping a comment

- [ ] Says something the code can't, and is still true
- [ ] Explains why, not what
- [ ] One idea, four sentences or fewer, precise enough to act on
- [ ] No commented-out code or stale TODOs left nearby
