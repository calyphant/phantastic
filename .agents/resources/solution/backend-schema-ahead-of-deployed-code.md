---
name: backend-schema-ahead-of-deployed-code
description: the API answers 500 with `column ... does not exist` (or the console shows errors on routes that worked) right after a database migration, plus 404s on a route the new code adds → the database moved on while the platform still serves an older backend build
tags: backend, deploy, migration, alembic, ProgrammingError, UndefinedColumnError, column does not exist, 404, release, sentry, ci
---

# The database is ahead of the deployed backend

## Symptom

- Backend Sentry floods with `ProgrammingError ... column <table>.<column> does not exist` on several routes at once.
- The console shows its error state on pages that loaded yesterday. Other routes, and anything that does not read that table, still work.
- A route the new code adds answers 404, which a one-line probe can confirm.

## Root cause

A migration dropped or renamed a column. Migrations are applied to the production database by hand or by a job, but the newest successful production deployment of the backend is older than the merge that changed the model. The old code keeps selecting the dropped column. Nothing in the frontend repo is wrong.

## Fix

- Redeploy or promote the backend commit that matches the database. Find the newest ready production deployment and any failed or unpromoted ones after it.
- Confirm by calling the affected public routes (health, a read route on the changed table) and the new route.
- To name the running build when logs are all you have, read the traceback line numbers and compare them with `git show <sha>:path/to/file.py | sed -n 'NNNp'`.

## Where it recurs

- The frontend calling a route the backend has not deployed yet, or the reverse. Merge order matters: backend first for additive changes, frontend first for removals.
- A deploy that silently does not ship: compare the newest merge on the backend's main branch with what production serves.
- After a contract change, run `pnpm api:generate` against the new `openapi.json` and read the changelog entry in `src/docs/api/` before assuming a frontend bug.
