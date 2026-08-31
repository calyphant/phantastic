# Query routes

Grouped by functional relation. For what each route does, see `src/docs/api/query.md`.

## Execution

1. `POST /{connection_id}/execute`
2. `POST /{connection_id}/stream`
3. `POST /{connection_id}/cancel`

## Explain & analysis

1. `POST /{connection_id}/explain`
2. `POST /{connection_id}/explain-ai`
3. `POST /{connection_id}/describe`

## History

1. `GET /{connection_id}/history`
2. `DELETE /{connection_id}/history`

## Saved queries

1. `GET /{connection_id}/saved`
2. `POST /{connection_id}/saved`
3. `DELETE /{connection_id}/saved/{query_id}`
