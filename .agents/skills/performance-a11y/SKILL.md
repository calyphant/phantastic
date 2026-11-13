---
name: performance-a11y
description: Keep the console fast and accessible. Use when building or reviewing any page, component, table, stream, chart or dialog, and before calling UI work done.
---

# Performance and accessibility

## Accessibility (C25, C29)

- Dialogs and drawers: focus moves in, is trapped, returns to the trigger on close; Esc closes unless a flight runs; the title is the accessible name (bits-ui dialog does this, do not rebuild it).
- Every control has a visible or `aria-label` name. Icon-only buttons have a label. State is never colour-only: pair colour with an icon or text (risk, blockers, diff).
- Tables use real table semantics; sortable headers are buttons with `aria-sort`; virtualised rows keep `aria-rowcount` and `aria-rowindex`.
- Live regions announce async results: toast, poll finished, stream failed.
- Keyboard: everything a mouse does is reachable; no hover-only information (tooltips need a focus equivalent).
- Contrast holds in dark mode; check both.

## Performance (D5, C22, C28)

- Large grids and logs are virtualised and bounded. Never render an unbounded list.
- Heavy widgets load on demand with dynamic `import()`: CodeMirror (`SqlEditor.svelte`), `@xyflow/svelte` and `elkjs` (series canvas), `layerchart`, `html-to-image`, `xlsx`, `pgsql-ast-parser`. Do not pull them into a layout.
- No `$effect` that only copies state; use `$derived`. No duplicate requests from two components asking for the same data.
- Server code on Workers: small bundle, no Node-only libraries.
- Measure before optimising: say the number, or it is a guess (M, P, S sections of `principles.md`).
