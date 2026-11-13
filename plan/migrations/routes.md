# Migrations routes

Grouped by functional relation. For what each route does, see `src/docs/api/migrations.md`.

## Timeline & CRUD

1. `GET /{connection_id}`
2. `POST /{connection_id}`
3. `GET /{connection_id}/{migration_id}`
4. `DELETE /{connection_id}/{migration_id}`

## Apply & rollback

1. `GET /{connection_id}/apply-status`
2. `POST /{connection_id}/{migration_id}/apply`
3. `POST /{connection_id}/apply-all`
4. `POST /{connection_id}/{migration_id}/rollback`

## Conflicts

1. `GET /{connection_id}/conflicts`
2. `POST /{connection_id}/{migration_id}/resolve`
3. `GET /{connection_id}/{migration_id}/conflict-diff`
4. `POST /{connection_id}/{migration_id}/explain-conflicts`
5. `POST /{connection_id}/{migration_id}/split`
6. `POST /{connection_id}/{migration_id}/suggest-rename-resolution`

## Validation & export

1. `POST /{connection_id}/validate`
2. `GET /{connection_id}/{migration_id}/export`

## Approvals

1. `POST /{connection_id}/{migration_id}/approval-requests`
2. `GET /{connection_id}/{migration_id}/approval-status`
3. `POST /{connection_id}/{migration_id}/approval-reviews`
4. `POST /{connection_id}/{migration_id}/approval-cancel`
5. `POST /{connection_id}/{migration_id}/approval-comments`
6. `GET /{connection_id}/{migration_id}/approval-comments`
7. `GET /{connection_id}/approval-requests`

## Apply windows

1. `GET /{connection_id}/apply-windows`
2. `POST /{connection_id}/apply-windows`
3. `PATCH /{connection_id}/apply-windows/{window_id}`
4. `DELETE /{connection_id}/apply-windows/{window_id}`

## Force audits

1. `GET /{connection_id}/force-audits`
2. `PATCH /{connection_id}/force-audits/{audit_id}/retention`

## Events

1. `GET /{connection_id}/events`
2. `PATCH /{connection_id}/events/{event_id}/retention`

## Governance policy

1. `GET /{connection_id}/governance-policy`
2. `PUT /{connection_id}/governance-policy`

## Notifications

1. `GET /{connection_id}/notifications`
2. `POST /{connection_id}/notifications/dispatch`
3. `POST /{connection_id}/notifications/claim`
4. `POST /{connection_id}/notifications/{notification_id}/sent`
5. `POST /{connection_id}/notifications/{notification_id}/failed`
6. `POST /{connection_id}/notifications/{notification_id}/retry`
7. `POST /{connection_id}/notifications/{notification_id}/dead-letter`
8. `POST /{connection_id}/notifications/{notification_id}/cancel`

## Series

1. `GET /{connection_id}/series`
2. `GET /{connection_id}/series/tree`
3. `POST /{connection_id}/series`
4. `GET /{connection_id}/series/{series_id}`
5. `PATCH /{connection_id}/series/{series_id}`
6. `POST /{connection_id}/series/{series_id}/activate`
7. `POST /{connection_id}/series/{series_id}/archive`
8. `POST /{connection_id}/series/{series_id}/restore`
9. `GET /{connection_id}/series/{source_series_id}/compare/{target_series_id}`
10. `POST /{connection_id}/series/{source_series_id}/rebase`
11. `POST /{connection_id}/series/{source_series_id}/merge`
12. `POST /{connection_id}/series/{series_id}/simulate`

## Environments

1. `GET /environments`
2. `POST /environments`
3. `PATCH /environments/{environment_id}`
4. `DELETE /environments/{environment_id}`

## Promotion runs

1. `POST /{source_connection_id}/series/{series_id}/promotion-runs`
2. `GET /promotion-runs/{promotion_run_id}`
3. `POST /promotion-runs/{promotion_run_id}/drift-check`
4. `POST /promotion-runs/{promotion_run_id}/import`
5. `POST /promotion-runs/{promotion_run_id}/apply`
6. `POST /promotion-runs/{promotion_run_id}/cancel`
7. `GET /promotion-runs/{promotion_run_id}/bundle`

## Diagnostics

1. `GET /{connection_id}/admin/diagnostics`
