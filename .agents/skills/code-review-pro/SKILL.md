---
name: code-review-pro
description: Review frontend changes in the Calyphant console (a diff, branch, commit, PR or the working tree) against its data-safety, tenancy, API-contract, runes, SSR, stream and accessibility rules. Use when asked to review, audit or check code, and before calling a feature done.
---

# Code review pro

A review here is **proof**, not suspicion. Every finding names the input that breaks, the path the code takes to break on it, and how you know (a traced call chain, a command you ran, a failing test). A hunch you cannot turn into a scenario is dropped, or listed as _plausible_ with the single thing that would confirm it.

The console changes people's databases. A review that polishes names while missing a client-invented confirmation, a token sent to the wrong scope or a leaked stream listener is worse than no review. Rank findings by harm.

The source of governance is `.agents/references/principles.md`. It holds every rule with an ID: `F`, `D`, `C`, `A`, `M`, `P`, `S`. This skill says how to check them and holds no rules of its own. Every finding cites an ID. Where this skill and `principles.md` disagree, `principles.md` wins.

## Step 1: Load the governing rules

Open `principles.md`. Always read Decision Order (D1 to D6) and Constraints (C1 to C49). Read Architecture (A1 to A17) when the change touches `src/lib/api`, a domain module, a status mapping or a view model. Read M, P, S when judging performance, scale or a new dependency.

**Done when** you can say which D rule decides a conflict in this change and every finding can cite an exact ID.

## Step 2: Scope the target

```bash
git status --short
git diff --stat && git diff          # working tree
git diff --cached                    # staged
git show <sha>                       # one commit
git diff <base>...HEAD               # branch
```

For a PR use the GitHub MCP `pull_request_read` (get_diff). Open every changed file in full plus the callers and callees it touches. Generated files (`src/lib/api/generated`, `openapi.json`) are checked against their source only.

**Done when** you can list every changed file and say you opened it.

## Step 3: Pick the lenses

| The change touches | Open |
| --- | --- |
| schema editor, migrations, series, approvals, apply, `apply_mode`, epochs, blockers | `references/schema-and-migrations.md` |
| `hooks.*`, cookies, tokens, refresh, scope, staff routes, API keys, Sentry, logs, connection strings | `references/auth-and-privacy.md` |
| `src/lib/api/**`, `openapi.json`, `src/docs/api/**`, error handling, request shapes | `references/api-and-data.md` |
| any `.svelte`, `.svelte.ts`, runes, effects, SSR, SSE, WebSocket, polling, abort | `references/svelte-and-state.md` |
| markup, styles, dialogs, menus, tables, charts, dark mode | `references/ui-a11y-perf.md` |
| any test, script or CI file, or a change that needs one | `references/tests-and-gate.md` |

Every review also opens `references/known-traps.md`.

**Done when** each changed file maps to a lens, or you wrote "no lens applies" with the reason.

## Step 4: Run the gate

```bash
pnpm check                           # wrangler types, paraglide compile, svelte-check
pnpm lint                            # prettier --check and eslint
pnpm knip                            # unused files, exports, dependencies
pnpm exec vitest --run <paths>       # specs for what changed
pnpm test:e2e                        # Playwright, alone, when a flow changed
```

Run heavy commands one at a time. Stop every process you started before you report. Tool output is evidence; a check you did not run is a claim you cannot make. Say "not run, and why" under Not verified.

## Step 5: Trace each lens

For each candidate finding: name the entry point, follow the data with `file:line` hops, state the concrete input, name the rule ID it breaks (no ID means advice, not a finding), then prove it with a test, a command or the generated type that makes it impossible. Check the exemptions in the lens before you flag.

## Step 6: Check the contracts around the change

- Route or shape changed: `openapi.json` and the generated client moved with it (`pnpm api:check`), and the matching `src/docs/api/<domain>.md` was updated (C34).
- A rule changed: `principles.md` first, then `AGENTS.md`, the skill, and the test or guard (C35).
- A route moved: the redirect table, nav lists and deep links still resolve, with a test that proves it.
- A bug was fixed: a failing test came first, and a non-obvious root cause has an archive entry (C36).

## Severity

| Level | Means | Typical rules |
| --- | --- | --- |
| **Critical** | breaks D1 or D2, loses data, crosses tenancy, leaks a secret, or crashes a main route | C1, C5, C8, C9, C17, C40, C41 |
| **Major** | breaks D3 or D4 | C12 to C16, C18, C19, C24, C25, C37 to C39, C43 to C46, a missing state, a non-exhaustive mapping (A6) |
| **Minor** | D5, D6 or drift | C26 to C33, naming (A5), M/P/S with no measured effect |

An M, P or S finding is Minor unless it breaches a stated budget, then Major. Cite the number.

## Exemptions

| Rule relaxed | Exempt when |
| --- | --- |
| M9 indexing | the list is 30 items or fewer |
| A12 no hidden retries | the documented single token refresh (`auth-session`) |
| C20 `$effect` | syncing with DOM, timers, observers, `matchMedia`, canvas or third-party widgets |
| A2 thin transport | `src/lib/api/**` wrappers are where wrapping lives |
| M1 deduplication | two screens that read alike but change for different reasons |
| C35 a test | a pure move or rename |

## Output format

No em dashes. Use the atomic style of `task-generator`.

```markdown
# Code Review Report

## Verdict: [CLEAN | CHANGES REQUIRED | BLOCKED]
**Summary**: [1 to 3 sentences]
**Reviewed**: [N files opened. Gate: check [pass|fail|not run], lint [..], knip [..], unit [..], e2e [..]]

## Fix Tasks ([N])
[1]. [VERB] [thing] in [file:function]
     Severity: [Critical | Major | Minor]
     Rule: [ID and name]
     Scenario: [exact input or state]
     Proof: [file:line hops, or command and output]
     Problem: [one sentence]
     Fix: [one sentence]
     Touches: [file:line_range]

## Verification Tasks ([V])
[N+1]. Verify [fix] by tracing [path]. Check: [condition]. Method: [inspection]

## Validation Tasks ([T])
[N+V+1]. [Run | Assert] [what]. Command: [..]. Expected: [..]. Validates: [numbers]

## Checked and clear
## Plausible, not confirmed
## Not verified
**Total**: [N] fixes + [V] verifications + [T] validations
```

Verdict: any Critical gives BLOCKED. Any Major or a failed gate on the change's files gives CHANGES REQUIRED. Otherwise CLEAN. Use concrete verbs (`Add`, `Remove`, `Guard`, `Key`, `Route`, `Move`), never `Fix`, `Update`, `Improve`, `Handle`.

## Mistakes that sink a review

1. Style over harm: Prettier, ESLint and svelte-check own style.
2. Ignoring the exemptions.
3. Reviewing the hunk and not the file and its callers.
4. A finding with no input ("could be null").
5. Trusting a fake backend or a fixture over `openapi.json` and the domain doc.
6. Recommending what the repo bans: stores, `$:`, `export let`, hand-written wire types, new UI libraries.
7. Vague fixes, padding, and citing a rule ID from memory. Open the file and copy the ID.
