---
name: design-system
description: Design and build Calyphant console UI. Use for any visual or component work. Covers colour tokens, the one primitive stack (shadcn-svelte over bits-ui), choosing containers, overlays and z-order, states, data surfaces, dark mode and copy.
---

# Design system

The console is a dense, technical tool (`R1` utility register) for people who read tables, SQL and diffs for hours. Tokens and primitives are fixed material, not defaults to override; calm operational density is the goal, not a gap to decorate. Place each control next to the result it changes. The root font size is 14px, so every rem-based size is one step tighter than stock Tailwind.

## Stack (C27)

- **Tokens** live in `src/routes/layout.css`: raw values once for light (`:root`) and dark (`.dark`), mapped to Tailwind classes in `@theme inline`. Surfaces and text: `bg-background`, `bg-surface`, `bg-surface-subtle`, `text-foreground`, `text-text-secondary`, `text-muted-foreground`, `border-border`. Brand: `bg-brand`, `bg-primary`. State: `success`, `error`, `warning`, `info` each with `-subtle` and `-border` variants. Database object kinds: `dv-table`, `dv-column`, `dv-index`, `dv-relation`. AI accent: `pulse`. Never a raw hex in a component.
- **Primitives**: shadcn-svelte over `bits-ui`, in `src/lib/components/ui/*`, config in `components.json` (style `nova`, aliases `#lib/...`). Installed: accordion, avatar, badge, breadcrumb, button, card, checkbox, dialog, dropdown-menu, form, input, label, progress, scroll-area, select, separator, skeleton, switch, table, tabs, textarea. Add more with the `shadcn` skill. Do not add flowbite, melt-ui or radix-ui.
- After `shadcn-svelte add`, the CLI writes `#lib/utils.ts.js` and `.../index.js` imports. `#lib` maps straight to files, so rewrite them to `.ts` before checking.
- Icons: `@lucide/svelte`, imported one by one. Toasts: `svelte-sonner`. Variants: `tailwind-variants`. Class merging: `cn()` from `#lib/utils.ts`. Fonts: Geist and Geist Mono (variable, self-hosted).
- Dark mode is a `.dark` ancestor (mode-watcher). Every colour decision works in both. Check both before calling it done.

## Restraint and anti-slop

- Never add glassmorphism, decorative gradients or glows, hero sections inside console views, fake KPI grids, or bounce/scale hover effects.
- Structural devices (borders, dividers, eyebrows, numbered markers like `01`/`02`) must encode real structure or sequence, never decorate.
- Strip motion from keyboard shortcuts, repeated section fade-ins, and grouped tooltip delays. Use motion only when it clarifies a state change.

## Layout and spacing

- **Discrete productive ladder (C27)**: use Tailwind's spacing steps, never arbitrary pixel gaps (`gap-[13px]`). At the 14px root: `gap-1` / `gap-1.5` inside a control or label-input pair; `gap-2` between sibling controls, toolbar items, and `PageHeader compact`; `gap-3` / `p-4` inside cards and form groups; `gap-4` / `mb-6` between distinct sections and standard `PageHeader`.
- **Proximity and alignment before borders**: group related items tightly with a visibly larger gap between groups, and align sibling controls to shared edges and equal heights. Separate regions with whitespace first; add a border only when whitespace is not enough, and never nest bordered cards.
- **Canonical console layouts**: `AppShell` already owns the outer shell (`AppSidebar`, `Header`, `BannerRegion`, main column `px-4 py-6 md:px-6`, and `SlidePanelHost`); pages do not add competing outer padding. Pick one shape per view:
  - **Work surface** (tables, SQL, diffs): `PageHeader compact`, full available column width.
  - **List-detail or supporting pane**: primary view in the main column, secondary inspector or editor in `SlidePanelHost` (docked beside on wide screens, collapsing cleanly on narrow widths). Always keep `min-w-0` on flex/grid children so panes shrink instead of overflowing.
  - **Toolbar + content**: keep filters and actions in one aligned bar that wraps cleanly at narrow widths.
- **Measure**: cap running prose (`max-w-prose`, as in `PageHeader`'s lead), never tables, SQL, or diffs.

## Pick the container by weight

| Weight | Use | For |
| --- | --- | --- |
| Structural | Collapsible sidebar rail, docked or push panel | App navigation, side-by-side editing, detail beside a list |
| Inline | Accordion, tabs, card | Dense forms, equal-hierarchy views, grouped data |
| Floating | Dialog (blocks), dropdown or popover (anchored), tooltip (transient) | A blocking decision, a short option list, a hint |
| Notification | Toast (non-blocking), banner (persistent status) | A result, a pending change or a maintenance notice |
| Mobile | Bottom sheet | Menus and options on narrow widths |

A flight that cannot be cancelled keeps its surface open and says why (C15, C25).

## Overlays and z-order (C25)

Use the scale in `layout.css`: `--z-base 0`, `raised 10`, `sticky 200`, `overlay 300`, `modal 400`, `dropdown 450`, `toast 500`, `tooltip 600`. The overlay primitives in `src/lib/components/ui` already take their layer from it (dialog and sheet backdrops `overlay`, their panels `modal`, popover, select and menus `dropdown`, tooltips `tooltip`), and `z-layers.spec.ts` fails on a raw `z-50` or higher. App chrome stays below `overlay`, so every modal covers it (`portal-menu-invisible-behind-overlay`). Sticky bars take one height variable and opaque full-bleed backgrounds (`sticky-headers-see-through-gaps-and-collision`).

## Every view has states (C24)

Loading uses `skeleton`. Empty says what to do next. Error says what failed and offers retry. Blocked lists the backend's blockers with their reasons. Do not ship an affordance whose state is missing.

## Data surfaces and forms

Tables and result grids are virtualised (`@tanstack/svelte-virtual`) and bounded (C28). Numbers align right, identifiers use the mono face, a truncated cell exposes its full value on focus, hover, and keyboard. Chip and tag groups wrap or use an operable `+n` disclosure; live counts carry context, never a bare number. Timestamps go through the shared formatter (C26). Charts use `layerchart` with the `dataviz` skill for colour and legend rules. Entity kinds (table, column, index, relation) use their `dv-*` colour plus an icon, never colour alone (C29).

Forms clear fixed field errors immediately, preserve user input when a submission fails, and warn before discarding unsaved edits.

## Copy

Short, literal, active voice, sentence case, no marketing tone. Name the object and the effect ("Drop column email from users"), never "Are you sure?" or "Submit". Keep the same verb across a flow: a "Publish" button produces a "Published" toast. Errors state what failed and how to fix it in the interface's voice; never apologise.
