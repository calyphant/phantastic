# Tables routes

Grouped by functional relation. For what each route does, see `src/docs/api/tables.md`.

## Discovery

1. `GET /{connection_id}`
2. `GET /{connection_id}/{table_name}/pk`

## Rows — read

1. `POST /{connection_id}/{table_name}/rows/query`
2. `GET /{connection_id}/{table_name}/stream`

## Rows — write

1. `POST /{connection_id}/{table_name}/rows`
2. `PATCH /{connection_id}/{table_name}/rows/{pk_value}`
3. `DELETE /{connection_id}/{table_name}/rows/{pk_value}`
4. `POST /{connection_id}/{table_name}/rows/bulk-delete`
5. `POST /{connection_id}/{table_name}/rows/bulk-update`
6. `POST /{connection_id}/{table_name}/rows/{pk_value}/undo`

## Row locks

1. `POST /{connection_id}/{table_name}/rows/{pk_value}/lock`
2. `DELETE /{connection_id}/{table_name}/rows/{pk_value}/lock`
3. `PUT /{connection_id}/{table_name}/rows/{pk_value}/lock`
4. `GET /{connection_id}/{table_name}/locks`

## Import

1. `POST /{connection_id}/import/init`
2. `POST /{connection_id}/import/chunk`
3. `POST /{connection_id}/import/complete`

## Export

1. `GET /{connection_id}/{table_name}/export/csv`
2. `GET /{connection_id}/{table_name}/export/json`

## Schema change shortcuts

1. `POST /{connection_id}/{table_name}/schema/columns`
2. `POST /{connection_id}/{table_name}/schema/indexes`
3. `POST /{connection_id}/{table_name}/schema/constraints/unique`
4. `POST /{connection_id}/{table_name}/schema/policies`
5. `POST /{connection_id}/import/schema/add-missing-columns`
6. `POST /{connection_id}/import/schema/create-table`
7. `POST /{connection_id}/import/schema/add-post-import-indexes`

## Sensitive columns

1. `PUT /{connection_id}/sensitive-columns`
2. `GET /{connection_id}/sensitive-columns`
