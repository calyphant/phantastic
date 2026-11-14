---
name: api-network-error-is-not-always-a-lost-connection
description: Sentry reports `ApiError: network_error` (status 0) or `TypeError: Failed to fetch` although the user was online → the browser reports a CORS rejection the same way: an origin the backend does not list, or a backend 500 that carries no CORS headers
tags: frontend, backend, sentry, network_error, ApiError, toApiError, Failed to fetch, status 0, CORS, access-control-allow-origin, preview, pages.dev, 500, handleError, preload
---

# `network_error` is also what CORS looks like

## Symptom

- `ApiError: network_error` (status 0) from `toApiError` (`src/lib/api/errors.ts`), thrown in a `load` or a proxy call.
- `TypeError: Failed to fetch` on a `__data.json` request from a hover or tap preload.
- The user was online. The backend log has a 500 for that call within the same second, or the page host is a preview URL such as `<hash>.pages.dev`.

## Root cause

A browser cannot tell a lost connection from a response it refused to expose. Three causes look identical:

1. **A real lost connection**: mobile data drops, a tab wakes from sleep, a preload is cancelled by navigation.
2. **A preview origin**: production CORS is an exact allowlist. A per-commit preview URL gets no `Access-Control-Allow-Origin`, so the browser hides the response and reports a network failure. Check with `curl -i -H "Origin: https://<hash>.pages.dev" <api>/health` and look for the header.
3. **A backend 500 without CORS headers**: an unhandled error is answered by the server framework's outer layer, which adds no CORS or `X-Request-ID` headers, so the browser cannot read it. A backend outage then shows up in the frontend's Sentry as `network_error`.

## Fix

- Teach the error classifier to recognise the raw `TypeError` and the `status 0` envelope as one "request did not complete" kind, and show a retry message, not a "you are offline" one.
- Previews: test on the production domain, or add one stable branch alias to the backend's allowed origins. A wildcard stays refused in production by design.
- When a burst of `network_error` arrives together, look for a backend 500 at the same second before touching the frontend.

## Triage order

1. Is it one user on mobile? Cause 1.
2. What is the page host? A `<hash>.pages.dev` host is cause 2.
3. Does `curl` with that `Origin` return the allow-origin header? If not, cause 2.
4. Is there a backend 500 in the same second (backend Sentry, platform log export)? Cause 3: fix the backend.

## Where it recurs

- Any new cross-origin call from the browser (`browserClient` goes through our own proxy, so it is not affected; `publicClient` in a universal `load` is).
- Preloads on hover: a cancelled preload is cause 1 and should not be reported.
