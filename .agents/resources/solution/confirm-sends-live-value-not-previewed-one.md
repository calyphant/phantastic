---
name: confirm-sends-live-value-not-previewed-one
description: a submit or confirmation sends a value read live (the page's newest schema epoch, a checkbox) instead of the one the preview was made with, so the server's stale check passes, or a cascade nobody previewed is sent
tags: schema-change, epoch, base_schema_epoch, STALE_SCHEMA, cascade, preview, confirm, flow, C44, C17
---

**Symptom**: A schema change previewed at epoch 4 is applied with `base_schema_epoch: 5` after
another tab moved the schema; the server's stale check passes and the change runs against a
schema the person never saw. Or the confirmed body of an extension drop carries `cascade: true`
although the preview showed a plain drop. With no epoch at all (its read still loading or
failed), the body omits `base_schema_epoch` and the server skips the check altogether.

**Root cause**: The flow snapshots the draft at preview (`#previewed`), but other inputs to the
body were read when each request went out: `#send` called `#epoch()`, which follows the page's
epoch query, and `ExtensionPanel`'s `send` spread the live `cascade` state over the body. A
refetch between preview and submit, or a tick while the submit ran, changed what was sent without
a new preview. An unknown epoch was treated as "send without one" rather than "not ready".

**Fix**: Pin everything the person approved at preview time. `SchemaChangeFlow` stores
`#previewedEpoch` in `#preview` and `#send` uses only that; a caller's `send` reads its fields from
the `body` it is given (`cascade: body.cascade === true`), never from component state. While the
epoch is unknown, `flow.access` refuses with `schema_state_unknown` (and `retryEpoch` when the
read failed), so nothing is sent. Specs: `flow.svelte.spec.ts` (the epoch section) and
`extensions.svelte.spec.ts` (the previewed cascade).

**Where it recurs**: Any caller of `editing.flow(...)` whose `send` closes over `$state` instead of
reading `body`; any new field the server checks against a preview (a token, a version, an etag);
any two-step write (preview then apply, challenge then confirm) elsewhere in the console.
