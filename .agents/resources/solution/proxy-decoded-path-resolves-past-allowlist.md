---
name: proxy-decoded-path-resolves-past-allowlist
description: a proxied path passes the allowlist yet reaches a refused backend route (`auth/`, `internal/`) → SvelteKit hands the proxy a decoded path, and `fetch` reads `\` and `%2e%2e` in it as separators and dot segments
tags: proxy, allowlist, path traversal, dot segment, backslash, percent encoding, %2e, %5c, decodeURIComponent, params, fetch, URL normalisation, security
---

- **Symptom**: A request to `/api/v1/users/x%5C..%5C..%5Cauth/login` or `/api/v1/users/%252e%252e/auth/login` passed `isAllowed` (no `..` segment, `users/` prefix) and was fetched upstream as `/api/v1/auth/login`, a route the allowlist exists to refuse. Found by the Phase 0 audit (task 83), not in production.
- **Root cause**: SvelteKit decodes route params, so `params.path` holds `users/x\..\..\auth/login` or `users/%2e%2e/auth/login`. The allowlist checked that decoded string, split on `/`. The proxy then pasted it into a URL, and the WHATWG URL parser treats `\` as `/` for http(s) and `%2e%2e` (any case, also `.%2e`) as `..`, so it resolved segments the check never saw. Checking one string and sending another is the bug.
- **Fix**: Send exactly the segments that were checked: `upstreamPath(path)` in `src/lib/server/proxy-allowlist.ts` encodes each segment with `encodeURIComponent` before the proxy builds the upstream URL, so `\` goes as `%5C` and `%2e` as `%252e`. Tests in `src/routes/api/v1/[...path]/proxy.spec.ts` assert the upstream pathname for each shape and fail without the fix.
- **Where it recurs**: Anywhere server code builds a URL from a param or user input after validating it: other proxies, redirect targets (`next=`), download or file routes. Validate the string that is sent, or encode after validating; never decode, check, then concatenate.
