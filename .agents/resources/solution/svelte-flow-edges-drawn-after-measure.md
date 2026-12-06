---
name: svelte-flow-edges-drawn-after-measure
description: diagram spec fails now and then with "actual value must be number or bigint, received undefined" reading an edge path → Svelte Flow draws edges only after it has measured the nodes, so a one-off querySelector right after the nodes show can find no path yet; poll the path
tags: svelte flow, xyflow, diagram, edge, path, measure, flaky, vitest, browser, querySelector, parallel, load
---

**Symptom.** `src/lib/features/schema/diagram/diagram.svelte.spec.ts` passes alone and in most full runs, but about one full `pnpm test:unit` run in three fails with `TypeError: actual value must be number or bigint, received "undefined"` at `routeOf(...)?.split(" L ").length`.

**Root cause.** The test waited for `aria-busy="false"` and for node text, then read `path.svelte-flow__edge-path` once with `document.querySelector`. Svelte Flow renders nodes first, measures them (ResizeObserver), and draws an edge only once both of its ends have dimensions. Under the load of a parallel run, that measure lands a frame or more after the nodes are visible, so the path is not in the DOM yet. The ELK layout being done says nothing about the edges being drawn.

**Fix.** Read edge geometry inside `expect.poll(() => routeOf(edge)...)`, not as a plain `expect(...)`. The later style checks already polled; the route checks now do too.

**Where it recurs.** Any assertion on Svelte Flow edges, edge labels or handles, and on anything else positioned after a ResizeObserver pass (virtualized rows, measured popovers). A plain `element()` or `querySelector` read after "the nodes are visible" is a race; use `expect.element` or `expect.poll`.
