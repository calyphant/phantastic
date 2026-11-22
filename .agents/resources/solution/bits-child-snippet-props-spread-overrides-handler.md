---
name: bits-child-snippet-props-spread-overrides-handler
description: a handler on an element inside a bits-ui `child` snippet never runs (drawer stays open after a nav click) → `{...props}` spread after the attribute replaces it with the primitive's own handler
tags: bits-ui, shadcn, child snippet, props spread, onclick, handler, attribute order, sidebar, drawer, menu button
---

- **Symptom** — Choosing an entry in the sidebar drawer navigated but left the drawer open over the page. No error; the `onclick` that closes it simply never ran.
- **Root cause** — bits-ui primitives (and shadcn wrappers such as `Sidebar.MenuButton`, `DropdownMenu.Item`, `Popover.Trigger`) hand their behaviour to a `child` snippet as `props`, which include event handlers. In Svelte 5, attributes apply in source order, so `<a onclick={close} {...props}>` lets the spread's `onclick` replace `close`. The markup reads as if both apply.
- **Fix** — Spread first, then the attributes that must win: `<a {...props} href={item.href} onclick={close}>`. When the primitive's own handler must also run, call it: `onclick={(event) => { props.onclick?.(event); close(); }}`. Cover the behaviour in a browser spec that clicks the element and checks the effect (here: the drawer closes), since a type check cannot see it.
- **Where it recurs** — Every `{#snippet child({ props })}` in `src/lib`: menu buttons, dropdown and context-menu items rendered as links, popover and tooltip triggers, `Command.Item` wrappers. Search for `{...props}` and check that nothing the component relies on is written before it.
