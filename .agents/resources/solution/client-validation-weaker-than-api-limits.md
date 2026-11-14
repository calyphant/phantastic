---
name: client-validation-weaker-than-api-limits
description: a form fails with a generic "not valid" the person cannot fix, or a stub accepts what the API would refuse → the client check is looser than the API's constraint (UTF-16 length, a missing max, an unchecked pattern or cross-field rule)
tags: forms, validation, openapi, limits, zod, superforms, maxLength, minLength, pattern, 422, validation_error, stub, msw, cross-field
---

# Client validation weaker than the API's limits

## Symptom

The user fills a form that looks valid, presses send and gets a generic error or a 422 they cannot act on. Or an e2e test passes against a stub that accepts any body, and the same flow fails against the real API.

## Root cause

The client's rule was written from memory, not from the contract:

- A missing upper bound (the API caps a name, reason or note).
- A length counted in UTF-16 units, while the API counts characters, so an emoji or accent changes the result. Trimmed and untrimmed text count differently.
- A pattern or token format the client never checked.
- A cross-field rule (one amount may not exceed another) that only exists server-side.
- A stub or mock that accepts what the API would refuse, so no test ever shows the gap.

## Fix

- Keep one table of limits, each entry naming the `openapi.json` field it comes from (`'POST /path#field'`), and a spec that resolves each source and compares min, max and pattern. A backend change then fails a test instead of reaching a user.
- Count characters through one helper (`Array.from(text.trim()).length`), never `.length`.
- Forms read from the table (`lengthProblem(value, LIMITS.x)`), so the message says required, too short or too long.
- Map the API's `422` field errors onto the form by `field`, and mirror cross-field rules in the schema with the same wording.
- A free-text field with a fixed list of values is a select, not a text box.
- Tighten stubs and msw handlers to the schema, with the documented error codes for the refused cases.

## Where it recurs

- Any form with a reason, name, note, code or amount: grep `\.length` and `trim().length` near user text.
- Token or link formats pasted by users (invite, reset, share links): validate the shape before calling the API and show the "invalid or expired" line.
- A new form built before the limits table has its field.
