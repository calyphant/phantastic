---
name: e2e-click-before-hydration
description: e2e click, hover or form submit on a server-rendered page does nothing or posts natively, the next step times out → it landed before hydration
tags: playwright, e2e, hydration, flaky, click, hover, dropdown, menu, toPass, ssr, form, submit, native post, data-hydrated
---

**Symptom.** `locator.click: Test timeout of 30000ms exceeded` while waiting for a `menuitem` right
after clicking the language button on `/`. It passed alone and failed about one run in four under
`--repeat-each`, more often once the home page grew a navigation menu and more script to hydrate.

**Root cause.** The page is server rendered, so the button exists and is clickable from the first
paint. `page.goto` resolves on `load`, which can come before Svelte has hydrated and attached the
button's handler. A click in that gap lands on inert HTML and opens nothing; Playwright then waits
for a menu that will never appear. A heavier page widens the gap, which is why it surfaced when the
site header gained the product menu.

**Fix.** Wait for hydration once, in the fixture, instead of retrying each gesture. The root layout
marks the document when it mounts (`document.documentElement.dataset.hydrated = ""` in
`src/routes/+layout.svelte`), and the `page` fixture in `e2e/fixtures/session.ts` wraps `goto` to
wait for it:

```ts
page.goto = async (url, options) => {
  const response = await goto(url, options);
  await page.locator("html[data-hydrated]").waitFor({ state: "attached" });
  return response;
};
```

Specs import `test` from `./fixtures/session.ts`. The old fix (retry the gesture inside
`expect(...).toPass()`) only covered gestures someone remembered to wrap; typing into a form and
pressing submit before hydration still failed (the form posted natively). A spec that means to
test the page without script opens its own context with `javaScriptEnabled: false`.

The product side matters too: a form that only works through script breaks for a person on a slow
connection in the same gap. A form whose submit is handled in the browser (an SPA superform) also
gets a server action at its `action` URL that does the same thing, as `/login` does with
`?/login`, carrying any query (`next`) the action needs.

**Where it recurs.** Any e2e step that opens something (dropdown, popover, dialog, menu) on a
server-rendered page as the first action after `goto`. Steps that only follow links or submit
native forms are safe: those work without script. A form submitted before hydration is not safe when the page handles the submit in script
only (SPA mode): it posts to the page's URL, which may have no matching action.
