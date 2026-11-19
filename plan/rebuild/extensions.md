# Extensions

PostgreSQL extensions on a connection, inside the Schema section (`/c/[connectionId]/schema/extensions`), as decided; it can move beside Schema later with only a URL change. Routes are placed in [routes.md](./routes.md).

Sources: `src/docs/api/extensions.md`, the schema-change flow in [migrations.md](./migrations.md).

## Page

- **Catalogue** (`GET /extensions/{id}`): every extension available on the database, with installed state, version, description and category. Filter: All, Installed, Not installed. Entries that are not curated may gain detail on a later load; they render with what they have.
- **Installed** view (`GET .../installed`) also feeds the connection overview.
- **Detail** panel (`GET .../{name}`): description, versions, dependencies, docs link.

## Enable and remove

- **Enable** (`POST .../enable`) and **Remove** (`DELETE .../{name}`) go through the shared schema-change flow, like any schema change: a dry run first shows the SQL, risk and dependencies; then the user applies with an `apply_mode` (now, pending, review required) and, when asked, `confirmed` with the `confirm_token`. A pending result appears on the migrations timeline.
- **Remove** is `RESTRICT` by default: the database refuses when other objects depend on the extension. "Also remove dependent objects" is an explicit opt-in with a destructive warning.
- Editor and above; a read-only connection disables both with the reason.
- Other pages link here when an extension is missing: `pg_stat_statements` from Monitoring's Queries tab, `vector` from the column type picker when `extensions_required` lists it.
