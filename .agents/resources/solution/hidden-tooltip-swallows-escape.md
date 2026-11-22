---
name: hidden-tooltip-swallows-escape
description: Escape does nothing the first time in a drawer, sheet or dialog, works the second time → a tooltip mounted with `hidden` still opens on focus and is the topmost Escape layer
tags: escape, keyboard, tooltip, hidden, bits-ui, dismissable layer, drawer, sheet, dialog, sidebar, menu button, focus
---

- **Symptom**: The sidebar drawer (below 1024 px) stayed open on Escape with focus on a nav entry; a second Escape closed it. No error. Found by the shell e2e (task 99), which pressed Escape once.
- **Root cause**: shadcn's `Sidebar.MenuButton` always wraps the entry in `Tooltip.Root` and only sets `hidden` on `Tooltip.Content` when the rail is expanded or on a phone. Focus still opens the tooltip, and bits-ui keeps a stack of Escape layers in which the newest open layer gets the key. The invisible tooltip was on top of the drawer, so it took the first Escape and closed itself.
- **Fix**: Mount the tooltip only while it can show: `src/lib/components/ui/sidebar/sidebar-menu-button.svelte` renders the plain button unless `tooltipContent` is set, the rail is collapsed and the screen is not a phone. `shell.svelte.spec.ts` ("closes the drawer on the first Escape") focuses an entry, presses Escape once and fails without the fix.
- **Where it recurs**: Any bits-ui layer kept mounted but visually hidden (`hidden`, `sr-only`, `opacity-0`) inside another layer: tooltips, popovers, hover cards. Hide a layer by not rendering it (`{#if}`), never by CSS, when it can still open on focus or hover. When Escape needs two presses, look for an invisible open layer first.
