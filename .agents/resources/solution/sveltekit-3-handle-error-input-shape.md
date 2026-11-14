---
name: sveltekit-3-handle-error-input-shape
description: a client `handleError` that reads `status` or `message` from its argument fails type-checking, never matches, or Sentry gets "Object captured as exception with keys: message, status" for every 404 → in SvelteKit 3 the hook receives `{ kind, error, event }`
tags: frontend, sveltekit, handleError, HandleClientError, kind, framework, 404, sentry, hooks.client.ts, captureException
---

# SvelteKit 3 hands `handleError` a `kind` and an `error`, not a status

## Symptom

- Sentry issues titled "Object captured as exception with keys: message, status" for a plain 404 that is reported as an unhandled exception.
- `svelte-check`: `Property 'status' does not exist on type 'ClientCaughtError & { event: ... }'` after writing `({ error, status }) => ...` from older SvelteKit habits.

## Root cause

The hook input is a union keyed by `kind`: `app` (thrown with `error()`), `framework` (SvelteKit's own errors such as a 404, with `error: { status, message }`), `validation` (server only) and `unknown` (anything else, with `error: unknown`). There is no top-level `status`. The 404 reached Sentry as an object, not an `Error`, because the hook passed `error` straight to `captureException`.

## Fix

```ts
export const handleError: HandleClientError = (input) => {
  if (input.kind === "framework" && input.error.status === 404) return;
  // report the rest
};
```

Narrow on `input.kind`. Returning nothing keeps the default error. The type is `CaughtError` in `node_modules/@sveltejs/kit/types/index.d.ts`.

## Where it recurs

- `src/hooks.server.ts` and `src/hooks.client.ts` use `handleErrorWithSentry()`: check what it does with 404s before adding a filter.
- Code that reads `status` from a hook argument or a `+error.svelte` prop: use `page.status`.
- A route that does not exist gets this 404 on every click. Fix the link first (see `nav-links-to-pages-that-do-not-exist`); the filter only removes the noise.
