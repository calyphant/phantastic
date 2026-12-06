---
name: panel-remounts-across-phone-breakpoint
description: an open slide panel's draft resets after a resize, rotation or full-page screenshot → the host rendered the content inside each frame, so crossing the phone breakpoint remounted it
tags: panel, slide panel, sheet, remount, draft lost, media query, IsMobile, breakpoint, screenshot, flaky e2e, playwright fullPage
---

## Symptom

An e2e test that filled the New table panel, previewed, and took a `fullPage` screenshot then
failed to find the next control: the panel was still open but showed an empty form. It failed
only now and then, only with screenshots on, and never when run alone without them.

## Root cause

`SlidePanelHost` rendered `{@render host.current.content()}` once inside the docked `<aside>` and
once inside the phone `Sheet`, chosen by `{#if phone.current}`. Chromium's `fullPage` screenshot
overrides the device metrics for a moment, which fires the `(max-width: 767px)` media query
`true` then `false`. Each flip destroyed one branch and built the other, so the panel's content
component was created anew and its `$state` draft went back to empty. A real window resize or a
tablet rotation does the same to a person.

## Fix

Render the content once, in a hidden parking element, and move its node into whichever frame is
shown with an attachment (`{@attach adopt}` on the aside body and on the sheet body). The cleanup
returns the node to the parking element only if it is still in that frame, since both frames can
switch in one update. Regression: `shell.svelte.spec.ts`, "keeps the panel's content mounted when
the window crosses the phone breakpoint", with an uncontrolled input that only survives if the
node does.

## Where it recurs

Any `{#if breakpoint}` that renders the same stateful snippet or component in two places: dialogs
that become sheets, drawers that become rails, tables that become cards. Probe it with a Playwright
`matchMedia` change listener and a `fullPage` screenshot.
