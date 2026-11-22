---
name: e2e-click-before-hydration
description: e2e click or hover on a server-rendered control opens nothing, the next step times out, about one run in four
tags: playwright, e2e, hydration, flaky, click, hover, dropdown, menu, toPass, ssr
---

**Symptom.** `locator.click: Test timeout of 30000ms exceeded` while waiting for a `menuitem` right
after clicking the language button on `/`. It passed alone and failed about one run in four under
`--repeat-each`, more often once the home page grew a navigation menu and more script to hydrate.

**Root cause.** The page is server rendered, so the button exists and is clickable from the first
paint. `page.goto` resolves on `load`, which can come before Svelte has hydrated and attached the
button's handler. A click in that gap lands on inert HTML and opens nothing; Playwright then waits
for a menu that will never appear. A heavier page widens the gap, which is why it surfaced when the
site header gained the product menu.

**Fix.** Retry the opening gesture until its result is visible, then act on the result:

```ts
const item = page.getByRole("menuitem", { name });
await expect(async () => {
  await page.getByRole("button", { name: /Change language$/ }).click();
  await expect(item).toBeVisible({ timeout: 1_000 });
}).toPass();
await item.click();
```

For a hover-opened menu, move the mouse away first inside the retry so each attempt is a fresh hover
(`e2e/site.e2e.ts`, the product menu test).

**Where it recurs.** Any e2e step that opens something (dropdown, popover, dialog, menu) on a
server-rendered page as the first action after `goto`. Steps that only follow links or submit
native forms are safe: those work without script.
