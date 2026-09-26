# Backups routes

Grouped by functional relation. For what each route does, see `src/docs/api/backups.md`.

## Backup CRUD

1. `GET /{connection_id}`
2. `GET /{connection_id}/{backup_id}`
3. `POST /{connection_id}`
4. `DELETE /{connection_id}/{backup_id}`

## Restore session lifecycle

1. `POST /{connection_id}/{backup_id}/restore-proposal`
2. `POST /{connection_id}/{backup_id}/restore-sessions`
3. `POST /restore-sessions/{restore_session_id}/preflight`
4. `POST /restore-sessions/{restore_session_id}/start`
5. `POST /restore-sessions/{restore_session_id}/snapshot`
6. `POST /restore-sessions/{restore_session_id}/snapshot-ack`
7. `POST /restore-sessions/{restore_session_id}/simulate-rewind`
8. `POST /restore-sessions/{restore_session_id}/abort`

## Legacy restore

1. `POST /{connection_id}/{backup_id}/restore`
2. `GET /restore/{job_id}/status`

## Import

1. `POST /import`

## Download & diff

1. `GET /{connection_id}/{backup_id}/download`
2. `POST /{connection_id}/diff`

## Schedule

1. `POST /{connection_id}/schedule`
2. `GET /{connection_id}/schedule`
3. `DELETE /{connection_id}/schedule`

## Workspace storage (BYO-S3)

1. `GET /storage`
2. `PUT /storage`
3. `PATCH /storage/credentials`
4. `DELETE /storage`
5. `PATCH /storage/limit`
6. `GET /storage/summary`

## Health & restore drill

1. `GET /{connection_id}/{backup_id}/health`
2. `POST /{connection_id}/{backup_id}/health/drill`
