---
name: stale-deploy-chunk-load-failure
description: "Failed to fetch dynamically imported module" (or a failed preload) after a deploy → an old tab asks for a hashed chunk that the new build removed, and the hook reports it as unhandled although nothing is shown
tags: frontend, sveltekit, deploy, chunk, dynamic import, version.json, preload, handleError, sentry, cloudflare pages
---

# Stale tab, removed chunk

## Symptom

Sentry reports `Failed to fetch dynamically imported module` (or a similar message per browser), unhandled, on a click between two routes. The breadcrumbs show `/_app/version.json` and a `__data.json` call just before it. The release tag is several deploys old, and requesting that chunk from production returns 404.

## Root cause

An old tab is running a build that no longer exists. SvelteKit notices the new version and falls back to a full navigation, so nothing is shown to the user, yet the failed preload was still reported by our hook. A flaky connection fails the same way.

## Fix

- A small classifier recognises the message each browser uses for a failed dynamic import.
- `hooks.client.ts` returns without reporting when the error matches.
- `+error.svelte` reloads once when the error is marked recoverable, so a real navigation lands on the new build. The "once" guard is a session flag, so it cannot loop.

## Where it recurs

- Any lazy-loaded heavy widget (editor, canvas, chart): a failed import there should offer a reload instead of an empty panel.
- Long-lived tabs in a console: users keep them open for days.
