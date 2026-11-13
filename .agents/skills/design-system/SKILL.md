---
name: design-system
description: Design and build Calyphant console UI (workspace, schema editor, query, migrations, billing, admin). Use for any visual or component work. Covers tokens, the one primitive stack, overlays and z-order, tables and density, dark mode and states.
---

# Calyphant design system

The console is a dense, technical tool: "Refined Industrial-Technical" (see the header of `src/app.css`). It serves people who read tables, SQL and diffs for hours. Prefer clarity and density over decoration.

## Stack (C27)

- Tokens live in `src/app.css`: `--bg`, `--surface`, `--surface-subtle`, `--border`, `--text-primary/secondary/muted`, `--brand`, and state colours `--success`, `--error`, `--warning`, `--info` with `-subtle` fills. Use them or the Tailwind semantic classes mapped to them. No raw hex in components.
- One primitive stack: `bits-ui` through shadcn-svelte (`src/lib/components/ui/*`, config in `components.json`, style `nova`, icons `@lucide/svelte`). Add primitives with the `shadcn` skill. Do not add flowbite, melt-ui or radix-ui.
- Variants with `tailwind-variants`, class merging with `tailwind-merge` and `clsx`. Fonts are Geist and Inter (variable, self-hosted).
- Dark mode is a `.dark` ancestor. Every colour decision works in both; check both before calling it done.

## Overlays and z-order (C25)

Use the scale `--z-base 0`, `raised 10`, `dropdown 100`, `sticky 200`, `overlay 300`, `modal 400`, `toast 500`, `tooltip 600`. A portaled menu opened from inside a drawer or modal must sit above that surface (`portal-menu-invisible-behind-overlay.md`). Sticky bars use one height variable and opaque full-bleed backgrounds (`sticky-headers-see-through-gaps-and-collision.md`).

## Containers

Pick by weight: page for a destination, drawer or docked panel for a sub-task beside the page, modal for a blocking decision, popover or dropdown for a short option list, toast for non-blocking results, banner for persistent status (`PendingChangeBanners.svelte`). A flight that cannot be cancelled keeps its surface open and says why (C15).

## Every view has states (C24)

Loading uses `skeleton`, empty says what to do next, error says what failed and offers retry, blocked lists the backend blockers with reasons. Do not ship an affordance whose state is missing.

## Data surfaces

Tables and result grids are virtualised (`@tanstack/svelte-virtual`) and bounded (C28). Numbers align right, identifiers use a mono face, truncated cells expose the full value on focus or hover and by keyboard. Timestamps use the shared formatter (C26). Charts use `layerchart` with the `dataviz` skill for colour and legend rules.

## Copy

Short, literal, no marketing tone inside the console. Name the object and the effect ("Drop column email from users"), never "Are you sure?". Use sentence case.
