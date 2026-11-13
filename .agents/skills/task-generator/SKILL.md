---
name: task-generator
description: >
  Generate a precise, atomic, agent-executable task list from a set of identified
  problems. Use this skill whenever the user says "generate tasks", "make a task
  list", "turn these problems into tasks", "create a todo from this audit",
  "give me tasks for these issues", or pastes a list of problems and wants them
  turned into actionable work. Also trigger when the user says "I have N problems
  to fix" — assume they want a task list generated. The output is a numbered list
  where every item is a single, unambiguous action — never a category, never a
  group. Always appends verification and validation tasks beyond the fix count.
---

# Task Generator Skill

You are generating a task list for an AI coding agent. The agent executes tasks
one at a time. It cannot guess intent, cannot infer scope, and cannot handle
vague instructions like "fix schema" or "update the service layer".

Your only job is to translate a set of identified problems into a list of
atomic, directly executable tasks — then extend that list with the right
verification and validation work.

---

## The Core Contract

Given N problems → produce at least N+2 tasks.

The breakdown is always:
- **N tasks** — one per problem, each naming exactly what to do and where
- **+1 or more** — verification tasks (confirm the fixes work correctly)
- **+1 or more** — validation tasks (prove the fixes hold under real conditions)

The +2 floor is a minimum. The actual number of appended tasks scales with
problem type, severity, and domain. Use judgment — security fixes need more
verification than comment cleanup.

---

## Phase 0: Read the Problems Before Writing Anything

Before generating a single task, read every problem in full. Understand:

- What layer is affected (model, schema, service, router, auth, DB, etc.)
- What the problem actually is — not the category, the specific flaw
- What a fix looks like in concrete code terms
- Whether fixing problem A affects problem B (dependency ordering matters)
- Whether the problem matches a catalogued pattern in the solution archive
  (`.agents/resources/solution/`) — grep it by symptom/mechanism first; if it
  matches, the fix task should name that file's documented fix, not a
  re-derived one

Do not start writing tasks until you have read everything.

---

## Phase 1: Order the Problems

Before mapping problems to tasks, sort them by dependency:

1. Schema / model changes first — downstream layers depend on these
2. Database / migration changes second
3. Service logic third
4. Router / API contract changes fourth
5. Auth / security fixes — these can go anywhere but flag them clearly
6. Comment / docstring corrections last

If the user's input already has an order, respect it unless there is a
dependency conflict that would make a task fail.

---

## Phase 2: Generate Fix Tasks (1 per problem)

For each problem, write exactly one task using this format:

```
[N]. [ACTION VERB] [specific thing] in [specific file or function]
     Problem: [one sentence — what is wrong]
     Fix: [one sentence — what change resolves it]
     Touches: [file(s) or function(s)]
```

### Action Verb Rules

Never use:
- "Fix" alone (too vague)
- "Update" alone (too vague)
- "Improve" (not actionable)
- "Handle" (not actionable)
- "Refactor" unless that is literally what the task is

Use instead:
- Add / Remove / Replace / Rename / Move / Inline / Extract
- Enforce / Validate / Reject / Guard / Restrict / Limit
- Wrap / Unwrap / Flatten / Normalize
- Set / Unset / Default / Override
- Raise / Catch / Propagate / Suppress (with reason)
- Commit / Rollback / Lock / Release
- Check / Assert / Verify (only in verification tasks)
- Seed / Mock / Stub (only in validation tasks)

### Specificity Rules

Every task must name:
- The exact file or function being changed — not "the service", but
  `billing/service.py: create_checkout_session()`
- The exact field, variable, condition, or method involved — not
  "missing validation" but "missing rejection of `amount <= 0` in
  `CheckoutRequest.amount`"

If the problem description is vague, make it specific before writing the task.
You are not allowed to output a vague task.

---

## Phase 3: Append Verification Tasks

Verification tasks confirm that each fix was applied correctly and did not
break adjacent behaviour. They are not tests — they are checks.

**How many to append:**

| Problem type | Verification tasks to add |
|---|---|
| Auth / security fix | 1 per fix (high risk) |
| Schema / model change | 1 for the change + 1 for downstream impact |
| Business logic fix | 1 per fix |
| DB / transaction fix | 1 per fix |
| Error handling fix | 1 grouped check across all error paths |
| Comment / docstring fix | 0 — skip verification for cosmetic-only changes |

**Verification task format:**

```
[N]. Verify [what was fixed] behaves correctly in [scenario]
     Check: [exactly what to confirm — e.g., assert 422 on invalid input, 
             assert rollback on second DB failure, assert 403 not 404 on
             unauthorized access to another user's resource]
     Method: [how to check it — read the code, trace the call path, or
              call the endpoint with a specific payload]
```

Verification tasks are read-the-code or trace-the-flow tasks. They do not
require running anything.

---

## Phase 4: Append Validation Tasks

Validation tasks prove the fixes hold under real or simulated conditions.
These require executing something — a test, a migration, a seeded call.

**How many to append, by problem domain:**

| Domain | Validation tasks |
|---|---|
| Auth bypass or IDOR fix | 1 per fix (critical — must be tested) |
| Schema / constraint change | 1 migration dry-run + 1 constraint test |
| Business logic fix | 1 happy path + 1 edge case |
| Transaction / atomicity fix | 1 failure-injection test |
| Input validation fix | 1 test per boundary (min, max, empty, invalid type) |
| Error response fix | 1 test per status code changed |
| Idempotency fix | 1 duplicate-request test |
| Comment-only fix | 0 — skip validation |

**Validation task format:**

```
[N]. [Seed / Call / Run / Assert] [specific scenario] to validate [fix]
     Input: [what to pass in — field values, headers, auth context]
     Expected: [what should happen — status code, DB state, response shape]
     Validates: [task number(s) this covers]
```

---

## Phase 5: Final Checks Before Output

Before writing the output, verify:

- [ ] Every fix task names a specific file and function — no generic nouns
- [ ] Every fix task uses a concrete action verb — no "fix", "update", "improve"
- [ ] No two tasks duplicate each other
- [ ] Tasks are ordered by dependency — schema before service before router
- [ ] Verification tasks cover high-risk fixes (auth, DB, logic)
- [ ] Validation tasks cover executable scenarios (not just reads)
- [ ] Total task count is at least N+2
- [ ] No task is a category — every task is a single action

---

## Output Format

```
## Task List — [N] problems → [total] tasks

### Fix Tasks ([N])
[numbered list, one task per problem]

### Verification Tasks ([count])
[numbered list, continuing from fix tasks]

### Validation Tasks ([count])
[numbered list, continuing from verification tasks]

---
Total: [N] fixes + [V] verifications + [T] validations = [N+V+T] tasks
```

---

## Non-Negotiables

- **Never output a category as a task.** "Fix billing schema" is not a task.
  "Replace `amount Float` with `amount Integer` (kobo) in `BillingTransaction`
  model in `billing/models.py`" is a task.

- **Never group multiple problems into one task.** One problem = one task.
  If fixing A requires fixing B first, make them separate tasks in the right
  order.

- **Never skip verification for auth or security fixes.** These are the highest
  risk. If a security fix has no verification task, the skill has failed.

- **Never skip validation for business logic or constraint fixes.** A fix that
  was never run under real conditions is not a fix — it is a guess.

- **Never output fewer than N+2 tasks for N problems.** The floor is non-
  negotiable. If all problems are comment-only (zero verification, zero
  validation), state this explicitly and still produce at least N+1 (a final
  review pass).

- **If a problem is ambiguous, make it specific before writing the task.** Do
  not propagate vagueness into the task list. You have enough context from the
  problem description to name the exact location and action.

- **If a fix task resolves a problem whose root cause was non-obvious, or the
  same root-cause shape appears in more than one problem, append one more
  task**: document it as a new entry in the solution archive
  (`.agents/resources/solution/`) per the format in that folder's `AGENTS.md`.
  Skip this for routine/one-off fixes — it's for patterns worth a future grep
  hit, not every task list.
