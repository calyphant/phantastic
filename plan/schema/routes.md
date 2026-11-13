# Schema routes

Grouped by functional relation. For what each route does, see `src/docs/api/schema-editor.md` and `src/docs/api/schema-intelligence.md`.

## Static metadata

1. `GET /column-types`
2. `GET /index-methods`
3. `GET /policy-capabilities`

## Discovery — read

1. `GET /{connection_id}`
2. `GET /{connection_id}/tables`
3. `GET /{connection_id}/tables/{table_name}`
4. `GET /{connection_id}/schema-epochs`
5. `GET /{connection_id}/pending-changes`
6. `GET /{connection_id}/projected`
7. `GET /{connection_id}/tables/{table_name}/projected`
8. `GET /{connection_id}/constraints`
9. `GET /{connection_id}/constraints/{constraint_name}`
10. `GET /{connection_id}/sequences`
11. `GET /{connection_id}/sequences/{sequence_name}`
12. `GET /{connection_id}/enums`
13. `GET /{connection_id}/tables/{table_name}/referencing-foreign-keys`

## Tables

1. `POST /{connection_id}/tables`
2. `PATCH /{connection_id}/tables/{table_name}/rename`
3. `DELETE /{connection_id}/tables/{table_name}`

## Columns

1. `POST /{connection_id}/columns`
2. `PATCH /{connection_id}/columns`
3. `PUT /{connection_id}/tables/{table_name}/columns/{column_name}`
4. `DELETE /{connection_id}/columns`

## Indexes

1. `POST /{connection_id}/indexes`
2. `PATCH /{connection_id}/indexes/{index_name}/rename`
3. `DELETE /{connection_id}/indexes/{index_name}`

## Constraints

1. `POST /{connection_id}/constraints/fk`
2. `PUT /{connection_id}/constraints/fk/{constraint_name}`
3. `PATCH /{connection_id}/constraints/fk/{constraint_name}/rename`
4. `POST /{connection_id}/constraints/check`
5. `POST /{connection_id}/constraints/unique`
6. `POST /{connection_id}/constraints/pk`
7. `DELETE /{connection_id}/constraints/{constraint_name}`

## Sequences

1. `POST /{connection_id}/sequences`
2. `PATCH /{connection_id}/sequences/{sequence_name}`
3. `DELETE /{connection_id}/sequences/{sequence_name}`

## Enums

1. `POST /{connection_id}/enums`
2. `POST /{connection_id}/enums/{enum_name}/values`
3. `PATCH /{connection_id}/enums/{enum_name}/values`
4. `DELETE /{connection_id}/enums/{enum_name}/values/{value}`
5. `DELETE /{connection_id}/enums/{enum_name}`

## RLS

1. `POST /{connection_id}/tables/{table_name}/rls/enable`
2. `POST /{connection_id}/tables/{table_name}/rls/disable`
3. `POST /{connection_id}/tables/{table_name}/rls/force`
4. `POST /{connection_id}/tables/{table_name}/rls/no-force`

## Policies

1. `GET /{connection_id}/tables/{table_name}/policies`
2. `POST /{connection_id}/tables/{table_name}/policies`
3. `PATCH /{connection_id}/tables/{table_name}/policies/{policy_name}`
4. `DELETE /{connection_id}/tables/{table_name}/policies/{policy_name}`

## Grants

1. `GET /{connection_id}/tables/{table_name}/grants`
2. `POST /{connection_id}/grants`
3. `DELETE /{connection_id}/grants`

## Comments

1. `PUT /{connection_id}/tables/{table_name}/comment`
2. `PUT /{connection_id}/tables/{table_name}/columns/{column_name}/comment`

## Diff — editor

1. `POST /diff`
2. `GET /diff/{job_id}/status`

## Diff — intelligence

1. `POST /{connection_id}/diff`
2. `POST /{connection_id}/diff-against-sql`
3. `POST /{connection_id}/diff-against-calyph`
4. `POST /{connection_id}/diff-migration`

## Export

1. `GET /{connection_id}/export`
2. `GET /{connection_id}/tables/{table_name}/export`

## Snapshot / auto-migrate / history

1. `POST /{connection_id}/snapshot`
2. `POST /{connection_id}/auto-migrate`
3. `POST /{connection_id}/history-diff`
