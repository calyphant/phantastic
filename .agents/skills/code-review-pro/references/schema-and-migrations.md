# Lens: schema and migrations

Rules: C1, C4, C12 to C17, A6, A8, A11. Skills: `schema-mutations`, `migrations-ux`.

Check:
- Did the client decide risk, a conflict, a confirmation, a migration id or an epoch? It must render the response instead. Search the change for string literals like `"destructive"`, `"risky"`, hardcoded confirmation text.
- Preview, then confirm, then apply, in that order, with the idempotency key stable across a double click.
- Stale epoch handling: apply after an epoch change must re-preview.
- `save_as_migration` or `stripLegacySaveAsMigration` in new code is a C4 finding.
- Status mappings: add a new status in the type and confirm the compiler complains (A6).
- Blockers are objects with `code` and `label`. A `string[]` of codes is A8.
- Series canvas: chain, merge and conflict edges survive the mapping; a parent miss does not fabricate a root.
- Modal close during a running flight: single `onclose` guarded.

Do not flag: a local draft that the backend then validates.

Also check (query editor, row editor, restore, import):
- Every path to a target database shows the same gates as the API: role, scope, writability, confirmation (C40). A new entry point with no gate is a bypass.
- A non-read statement carries the confirmation token for the exact SQL shown; editing the SQL discards it (C41). A destructive row write uses its own preview's token, not a boolean.
- Unknown facts (RLS, grants) render as unknown (C43). Unparseable SQL renders as risky (C48).
- A held lock, a closed apply window or a stale epoch disables apply with the reason and the expiry (C44, C45).
- Restore: refused up front when the role cannot write; a failed restore shows its record (C46).
