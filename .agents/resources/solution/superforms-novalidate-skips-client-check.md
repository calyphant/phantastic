---
name: superforms-novalidate-skips-client-check
description: a server-action superForm with client `validators` still posts an invalid form (the error only appears after the round trip) → superforms skips its own check when the form has `novalidate` and is not SPA
tags: superforms, superForm, novalidate, validators, client validation, server action, use:enhance, onSubmit, validateForm, round trip, posted
---

# A `novalidate` server-action form posts without its browser check

## Symptom

- A form with `use:enhance`, client `validators` and `novalidate` showed the right error for an invalid value, but only after a POST to its action came back. A test counting POSTs saw one.
- An e2e test that asserted "nothing was posted" passed for a while only because blur validation moved the submit button and swallowed the click (see `superforms-spa-form-defaults-and-blur-validation.md`). Once the click landed, the POST showed.

## Root cause

`superForm.js`, "Client validation": `noValidate` is true when the form is not SPA and has the `novalidate` attribute (or the submitter has `formnovalidate`). Then `validateForm` is not run on submit at all and the data goes to the action, whose `superValidate` answers with the errors. `novalidate` is there on purpose, so the browser's own bubbles do not replace the console's messages.

## Fix

Run the check in `onSubmit` and cancel on failure: `checkBeforeSend()` in `src/lib/features/forms/check-before-send.ts`.

```ts
const check = checkBeforeSend();
const sf = check.attach(superForm(data.form, { validators: schema.client, onSubmit: check.onSubmit }));
```

It calls `validateForm({ update: true, focusOnError: true })`, so the errors show and focus moves to the first one. The form is attached after it is made because the handler sits in that form's own options (a getter there makes TypeScript infer the form's type from itself). Prove it with a test that counts POSTs and expects none.

## Where it recurs

- Every `superForm(data.` call over a `+page.server.ts` action whose `<form>` has `novalidate`: `grep -rn "superForm(data\." src`. SPA forms (`SPA: true`) are not affected.
- Any test that asserts "caught in the browser" by the error text alone: the server sends the same text.
