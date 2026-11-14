# Backend API docs

Copies of the backend's API docs, one file per domain (`docs/api-doc/` in `calyphant/calyph-ant`, copied from branch `feat/vortex-raven-5f43`; point this at `main` once that branch is merged). Do not edit them here. To update, copy the files again from the backend repo, then run `pnpm api:generate` and `pnpm api:check`.

## What each source is for

- `openapi.json` (repo root): the schema. Every route, parameter and type. The generated client is built from it and nothing else.
- `src/docs/api/*.md`: the insight. Why a route exists, who may call it, request and response fields with their rules, status codes, error codes to switch on, side effects and the behaviour behind them. Design a screen or flow against the doc, then build it with the generated types.
- If a doc and `openapi.json` disagree on a shape, trust `openapi.json` and report the doc as stale. The docs are hand written and can be wrong.

## How to read a domain doc

Read the Overview, Authentication (which token scope the routes need) and Error Codes first, then the route sections you use, then the Changelog (newest first; a breaking entry says what the frontend must change) and the Behaviour Notes (the rules behind the routes: limits, holds, approvals, lifecycles).

## Index by area

| Area | Doc |
| --- | --- |
| Sign in, tokens, refresh, password and email changes | `auth.md` |
| Profile, preferences, API keys | `users.md` |
| Workspaces, members, invites, share links | `teams.md` |
| Connections and their health | `connections.md` |
| Tables, rows, imports | `tables.md` |
| Visual schema changes | `schema-editor.md` |
| Schema analysis and suggestions | `schema-intelligence.md` |
| Migrations: planning, apply, governance | `migrations.md`, then `migrations-frontend-guide.md` for how to render them |
| Query, saved queries, history | `query.md` |
| Backups, restore, schedules, backup storage | `backups.md` |
| Monitoring | `monitoring.md` |
| Notifications | `notifications.md` |
| Extensions | `extensions.md` |
| AI | `ai.md` |
| Billing and plans | `billing.md` |
| Realtime: SSE, pubsub, WebSocket | `sse-pubsub-websocket.md` |
| App-level health and system routes | `system.md` |
| Staff admin routes (account token plus the platform role) | `admin.md` |
| Database CA bundles | `CA-BUNDLES.md` |

The backend's own `README.md` for this folder is not copied. It lists `sse-pubsub-webhook.md`, which does not exist; the file is `sse-pubsub-websocket.md`. `internal/*` routes are server to server and are not generated into the client.
