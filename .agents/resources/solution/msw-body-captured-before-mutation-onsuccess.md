---
name: msw-body-captured-before-mutation-onsuccess
description: a spec asserting a mutation's onSuccess side effect in the same tick as the MSW body capture flakes, because the handler runs before TanStack calls onSuccess
tags: msw, tanstack-query, onSuccess, race, flaky spec, expect.poll
---

## Symptom

A component spec polls for the request body a mutation sent (`await expect.poll(() =>
bodies.length).toBe(1)`) and then asserts, in the same tick, something the mutation's
`onSuccess` does — a `replaceState`, a refetch callback, a settled step. It passes most
runs and fails others with the side effect still at its initial value (`changed` is `0`,
the URL has no `?schema=`), even though the body assertion just passed.

## Root cause

The MSW handler captures the body while answering the request, which happens before
the generated client resolves the mutation and before TanStack Query calls `onSuccess`.
`expect.poll` resolving only proves the handler ran, not that the mutation settled. On a
loaded machine the gap between the two widens past the assertion. The same race bites
any assertion on `onSettled` (the apply flow), a mutation's `onSuccess`, or a
`replaceState` the success performs.

## Fix

Poll for the side effect itself instead of asserting it after the body poll:
`await expect.poll(() => changed).toBe(1)`. The body assertions stay as they are — they
prove what was sent — and the poll proves the success path ran. Do not "fix" it by
awaiting a sleep or by asserting the body later.

## Where it recurs

Every component spec that captures a mutation body in an MSW handler and asserts an
`onSuccess`/`onSettled` effect: drift check, import, apply, cancel, and any later
mutation spec written in the same shape.
