---
name: superforms-spa-form-defaults-and-blur-validation
description: a superForm in SPA mode re-runs the page's load on every submit, throws "Cannot set properties of undefined (setting 'form')" in a component test, or the first press of the send button does nothing while an error message appears → `SPA: true` keeps `applyAction` and `invalidateAll` on, and blur validation moves the button under the pointer
tags: superforms, superForm, SPA, applyAction, invalidateAll, page.form, validationMethod, submit-only, blur, layout shift, click, focus, autoFocusOnError, component test, vitest
---

# A superforms SPA form with surprising defaults

## Symptom

- A form that talks to the API directly (no `+page.server.ts` action) made the whole page's `load` run again after every successful submit.
- In a browser component test every submit logged `TypeError: Cannot set properties of undefined (setting 'form')` from `applyAction`, the submit button stayed disabled, and the next `click()` timed out.
- The first press of the send button did nothing visible except show a field error, and focus stayed on the button. A second press worked. `autoFocusOnError`, `onSubmit` and `onUpdated` did not help, because none of them ran.

## Root cause

- `superForm(..., { SPA: true })` still publishes each result to `page.form` through `applyAction` and calls `invalidateAll()` on success. Superforms only turns both off by default when `SPA` is a string (an action URL). Outside a SvelteKit page, as in a component test, `applyAction` has no page state to set, so it throws after `onUpdate`.
- The default `validationMethod` is `auto`: a field is checked when it loses focus. Pressing the send button blurs the field, the error is inserted above the button, and the button moves between press and release, so the browser fires no `click`. Real users hit this too, most of all on a phone.

## Fix

- For a form that reads nothing from `page.form` or the page's `load`, pass `applyAction: false` and `invalidateAll: false` next to `SPA: true`, and refresh what changed through TanStack Query.
- Pass `validationMethod: "submit-only"` on a form whose errors appear above its send button. With errors only on send, nothing moves before the click, and superforms' focus on the first `[aria-invalid="true"]` field works with the default `autoFocusOnError`.
- When "focus does not move" is the symptom, first check that the submit really ran: assert on the request, not on focus.

## Where it recurs

- Any SPA-mode `superForm` that only calls the API client: `grep -rn "superForm(" src`.
- Any new component test that renders a component containing `superForm`.
