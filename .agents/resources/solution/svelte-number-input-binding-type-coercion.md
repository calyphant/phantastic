---
name: svelte-number-input-binding-type-coercion
description: typing into a bound number input crashes the page with the root error boundary → `bind:value` on `type="number"` coerces input to a number or null, so a string method like `.trim()` throws a TypeError inside a `$derived`
tags: svelte, svelte5, runes, derived, input, type-number, bind-value, coercion, trim, TypeError, error-boundary
---

# `bind:value` on `type="number"` breaks string methods

## Symptom

Typing one character into an `<input type="number">` collapses the whole page into `+error.svelte`. The console shows `TypeError: value.trim is not a function` inside a `$derived` during re-render.

## Root cause

`<input type="number" bind:value={state} />` coerces keystrokes into a `number` (or `null` when emptied). If the state is declared `$state<string>("")`, or validation assumes text, typing `5` replaces the string with the number `5`, and the `$derived` calls `5.trim()`.

## Fix

Never assume state bound to `type="number"` stays a string. Type it `number | string | null` and funnel it through one coercion helper before any string method:

```ts
function toText(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function toMinorUnits(value: unknown, exponent: number): number | null {
  const text = toText(value);
  if (!text) return null;
  const number = Number(text);
  return Number.isNaN(number) || number <= 0 ? null : Math.round(number * 10 ** exponent);
}
```

## Where it recurs

- Any form with numeric limits or thresholds on a plain number input: quotas, timeouts, row limits, retention days, page sizes.
- Migrating a text input to a number input without auditing the validation helpers downstream.
