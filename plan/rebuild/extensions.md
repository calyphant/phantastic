# Extensions

PostgreSQL extensions on a connection, beside the Schema section at `/c/[connectionId]/extensions`: inside `/schema` it would hide a schema named `extensions`, which Supabase databases have ([phase-5.md](./phase-5.md) D1). Routes are placed in [routes.md](./routes.md).

Sources: `src/docs/api/extensions.md`, the schema-change flow in [migrations.md](./migrations.md).

## Page

- **Catalogue** (`GET /extensions/{id}`): every extension available on the database, with installed state, version, description and category. Filter: All, Installed, Not installed. Entries that are not curated may gain detail on a later load; they render with what they have.
- **Installed** view (`GET .../installed`) also feeds the connection overview.
- **Detail** panel (`GET .../{name}`): description, installed and default version, category, whether it needs a superuser role, docs link. `ExtensionDetail` has no versions list and no dependencies (D30).

## Enable and remove

- **Enable** (`POST .../enable`) and **Remove** (`DELETE .../{name}`) go through the shared schema-change flow, like any schema change: a dry run first shows the SQL, risk and dependencies; then the user submits with an `apply_mode` (now, pending, review required). Every extension change needs confirmation, so the submit answers `blocked` with `CONFIRMATION_REQUIRED` and the token in the `CONFIRMATION_CHALLENGE` warning, and the confirmed submit sends it back: three calls each time (schema-editor.md, "Confirmation tokens"). A pending result appears on the migrations timeline.
- **Remove** is `RESTRICT` by default: the database refuses when other objects depend on the extension. "Also remove dependent objects" is an explicit opt-in with a destructive warning.
- Editor and above, with the same rule as every schema change (schema.md, rule 6): on a read-only connection the preview runs and the change can be saved for later, but not applied now (D12).
- Other pages link here when an extension is missing: `pg_stat_statements` from Monitoring's Queries tab, `vector` from the column type picker when `extensions_required` lists it.
