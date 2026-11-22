---
name: share-preview-shows-theme-script
description: A shared link's preview text shows JavaScript (the theme or favicon logic) instead of the page's words → no Open Graph tags, so the scraper falls back to the head, where an inline theme script comes first
tags: open graph, og, twitter card, social share, link preview, unfurl, meta description, mode-watcher, theme script, favicon, head order, seo
---

- **Symptom**: Pasting the site's link into a chat app or social site showed code in the preview, read at the time as the "smart theme favicon" logic. The page itself looked fine.
- **Root cause**: The page had no `og:*` or `twitter:*` tags. A scraper without them falls back to whatever text it finds first, and the first thing in the head was an inline script: the old app's anti-flash theme script, and now `ModeWatcher`'s `setInitialMode`, which it injects into `<svelte:head>` where it is mounted. The favicon links were never the cause; a `<link>` carries no text.
- **Fix**: Every public page renders `SiteMeta.svelte` (`src/lib/features/site`), which writes the description, canonical URL and the full Open Graph and Twitter set with an absolute `og:image` (a 1200x630 PNG per locale from `pnpm og:render`). `<ModeWatcher />` moved to the end of `src/routes/+layout.svelte`, so its script lands after the page's head tags while still running before first paint. `e2e/site.e2e.ts` reads the raw HTML as a scraper does and fails if a tag is missing or comes after the first `<script>`.
- **Where it recurs**: Any new public route (pricing, domain pages, share links): give it `SiteMeta`, not a bare `<title>`. Any library that injects a head script (analytics, theme, consent banners): mount it after the page content, and check a preview with the raw HTML, not the browser's DOM. When a preview looks wrong, the share image and text come from the server render only; nothing that runs in the browser reaches a scraper.
