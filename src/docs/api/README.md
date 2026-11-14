# Backend API docs

Copies of the backend's `docs/api`, one file per domain. Do not edit them here. To update, copy the files again from the backend repo, then run `pnpm api:generate` and `pnpm api:check`.

## What each source is for

- `openapi.json` (repo root): the schema. Every route, parameter and type. The generated client is built from it and nothing else.
- `src/docs/api/*.md`: the insight. Why a route exists, who may call it, request and response fields with their rules, status codes, error codes to switch on, side effects and the behaviour behind them. Design a screen or flow against the doc, then build it with the generated types.
- If a doc and `openapi.json` disagree on a shape, trust `openapi.json` and report the doc as stale. The docs are hand written and can be wrong.

## How to read a domain doc

Read the Overview, Authentication (which token scope the routes need) and Error Codes first, then the route sections you use, then the Changelog (newest first; a breaking entry says what the frontend must change) and the Behaviour Notes (the rules behind the routes: limits, holds, approvals, lifecycles).

## Index by area

The docs are named for the API tags in `openapi.json`. When a domain doc is not copied yet, build nothing against that area until it is.

| Area                                        | Doc                                               |
| ------------------------------------------- | ------------------------------------------------- |
| Sign in, tokens, password and email changes | `auth.md`                                         |
| Profile, preferences, API keys              | `users.md`                                        |
| Workspaces, members, invites, share links   | `teams.md`                                        |
| Connections                                 | `connections.md`                                  |
| Tables, rows                                | `tables.md`                                       |
| Schema editor, schema intelligence          | `schema-editor.md`, `schema-intelligence.md`      |
| Migrations, series, approvals               | `migrations.md`                                   |
| Query                                       | `query.md`                                        |
| Backups and backup storage                  | `backups.md`                                      |
| Monitoring                                  | `monitoring.md`                                   |
| Notifications                               | `notifications.md`                                |
| Extensions                                  | `extensions.md`                                   |
| AI                                          | `ai.md`                                           |
| Billing and plans                           | `billing.md`                                      |
| Audit log                                   | `audit.md`                                        |
| Events, SSE, WebSocket                      | the realtime doc                                  |
| Staff admin routes                          | `admin.md` (account token plus the platform role) |

`internal/*` routes are server to server and are not generated into the client.
