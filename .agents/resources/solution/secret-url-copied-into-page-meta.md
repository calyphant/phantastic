---
name: secret-url-copied-into-page-meta
description: a token-bearing URL (/share/<token>, /invite/<token>) leaks into canonical and og:url tags → the shared SiteMeta writes the page URL into the head
tags: secret, token, share link, invite, meta, canonical, og:url, referrer, SiteMeta, head
---

**Symptom.** Found while building `/share/[token]` and `/invite/[token]` (Phase 2, D7, D8): the
page moves the token out of the address bar, yet the server-rendered head still holds it in
`<link rel="canonical">` and `<meta property="og:url">`, where any script, crawler or copied HTML
can read it.

**Root cause.** `SiteMeta` (`src/lib/features/site/SiteMeta.svelte`) builds `canonical` and
`og:url` from `page.url`, which is right for public marketing pages and wrong for any page whose
path is a bearer secret. A page that reuses the public frame picks it up by habit.

**Fix.** A token page sets only a plain `<title>` and `<meta name="referrer" content="no-referrer">`
in its own `<svelte:head>` and never renders `SiteMeta`. Its `load` also sets
`referrer-policy: no-referrer` and `cache-control: no-store`, and the browser moves the token into
component state with a shallow `goto` before anything is pressed.

**Where it recurs.** Any route with a secret in its path: share and invite links, and future
one-time download links. `SiteMeta` drops the query string, so the email links that carry their
token in the query (`verify-email`, `reset-password`, `change-email/confirm`) are safe with it;
moving such a token into the path would not be. Check the head of the server-rendered HTML, not
only the address bar.
