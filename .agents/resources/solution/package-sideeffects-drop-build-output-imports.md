---
name: package-sideeffects-drop-build-output-imports
description: wrangler pages dev or deploy warns "Ignoring this import because ... was marked as having no side effects [ignored-bare-import]" → the app's package.json `sideEffects` list also covers .svelte-kit output, so esbuild drops bare chunk imports from the worker
tags: wrangler, esbuild, sideEffects, ignored-bare-import, package.json, worker, bundle, warning, cloudflare
---

# `sideEffects` drops bare imports from the worker bundle

## Symptom

`pnpm preview` (or a deploy) prints, once per chunk:

```
▲ [WARNING] Ignoring this import because "../output/server/chunks/events.js" was marked as having no side effects [ignored-bare-import]
```

The site still works, so the warning looks safe to ignore.

## Root cause

`package.json` lists the files that have side effects (`"sideEffects": ["**/*.css", "src/paraglide/**"]`)
so bundlers can tree-shake the rest of the source. Wrangler bundles `.svelte-kit/output/server` with
esbuild, and those files sit under the same `package.json`, so the list applies to them too. Every
`import "./chunk.js"` that Vite left to keep module order is then dropped from the worker. Today's
chunks are pure, so nothing visible breaks; the first chunk that registers something on import
would vanish from production without an error.

## Fix

Declare the build output as having side effects, so esbuild keeps its imports as written:

```json
"sideEffects": ["**/*.css", "src/paraglide/**", ".svelte-kit/**"]
```

Check: `pnpm preview` prints no `ignored-bare-import`, and the client bundle size is unchanged.

## Where it recurs

Any bundler step that runs over generated output inside the package: Wrangler, Pages Functions,
a second esbuild or Rollup pass, or a new adapter's output folder (add it to the list too).
