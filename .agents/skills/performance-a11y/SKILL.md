---
name: performance-a11y
description: Keep the console fast and accessible. Use when building or reviewing any page, component, form, table, stream, chart or dialog, and before calling UI work done.
---

# Performance and accessibility

## Accessibility (C25, C29)

- Semantic HTML first: one `h1` per page, landmarks (`header`, `nav`, `main`), real `button` and `a`. Never `div onclick`.
- Dialogs and drawers: focus moves in, is trapped, returns to the trigger on close. Esc closes unless a flight runs, and then the UI says why. The title is the accessible name (the bits-ui dialog does this, do not rebuild it).
- Every control has a visible or `aria-label` name. Icon-only buttons have a label. State is never colour-only: pair colour with an icon or text (risk, blockers, diff, status).
- Forms: visible labels, error text linked with `aria-describedby`, errors announced and shown inline, not only as a toast. Focus goes to the first invalid field on submit.
- Tables use real table semantics. Sortable headers are buttons with `aria-sort`. Virtualised rows keep `aria-rowcount` and `aria-rowindex`.
- Live regions (`aria-live="polite"`) announce async results: toast, poll finished, stream failed.
- Keyboard: everything a mouse does is reachable, with a visible focus ring and a target of at least 24 by 24 CSS px. No hover-only information: tooltips need a focus equivalent. `Enter` shortcuts ignore IME composition (`event.isComposing`).
- Rapid or interrupted interactions may cancel animation, but the final semantic state, focus, and content must remain intact.
- Contrast holds in dark mode. Honour `prefers-reduced-motion`.

## Performance (D5, C22, C28)

- Server-render first paint. Do not gate content on client JS or on a query.
- Large grids, logs and result sets are virtualised and bounded. Never render an unbounded list.
- Heavy widgets load on demand with dynamic `import()`: CodeMirror, `@xyflow/svelte` with `elkjs`, `layerchart`, `html-to-image`, `pgsql-ast-parser`. Never pull them into a layout. A failed lazy import offers a reload (`stale-deploy-chunk-load-failure`).
- Import icons one by one from `@lucide/svelte`. Fonts are self-hosted variable files, no font CDN.
- Prefer CSS for motion. Animate `transform` and `opacity` only.
- Avoid layout shift on load and after interaction: reserve space for async content, hover, and selected states, and never change font weight on selection.
- Narrow and touch viewports: use `dvh` over `100vh`, gate hover styles behind `@media (hover: hover)`, avoid tap-highlight flashes, respect safe areas, and keep touch input font size at or above 16px where iOS zoom would trigger.
- No `$effect` that only copies state: use `$derived`. No duplicate requests from two components asking for the same data.
- Server code runs on Workers: small bundle, no Node-only libraries (C22).
- Measure before optimising. Say the number, or it is a guess (M, P, S sections of `principles.md`).

## Verify

Add an `@axe-core/playwright` scan to e2e for each main surface in light and dark (see `testing`), then check a narrow width in a real browser (`ui-testing`).
