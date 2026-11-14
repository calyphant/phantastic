---
name: keyed-each-duplicate-key-from-api-data
description: a page shows the error view and Sentry reports `each_key_duplicate` → a keyed `{#each}` uses an API value (a url, a name, an option label) as its key and the data lists that value more than once, or two pages of a paged list return the same row
tags: frontend, svelte, each, each_key_duplicate, key, keyed each, api data, pagination, join pages, hydration, error page
---

# A keyed `{#each}` over data that repeats its key

## Symptom

A page opens to the generic error view. Sentry shows `https://svelte.dev/e/each_key_duplicate` on that URL, and only for some records. The stub data never reproduces it.

## Root cause

The key was assumed unique and the API does not promise it:

- A name, label or url listed twice (one entry per related object that happens to share it).
- A row that moves while the user scrolls (a new record, a status change), so two consecutive pages both return it.
- A list that counts children, not groups, per page, so a group continues on the next page and its key arrives twice.
- One bad record breaks the whole list that contains it, because the component throws during render.

## Fix

- Fix the data where it is consumed: dedupe by the key (keep the first), or add the index to a composite key for a list that is never reordered (`${id}:${index}`).
- Join pages through one helper (`joinPages(pages, key)`) instead of concatenating, and merge groups that continue across a page (`mergeGroups`).
- Read the route's `page_size` and paging notes in `src/docs/api/` to learn whether it counts rows or groups.
- Reproduce it first: a fixture that mirrors the real repeat, and a component test that fails without the fix.
- When the report names one component, grep every `{#each ... (key)}` over the same data. The first fix usually covers only the component in the stack trace.

## Where it recurs

- Any new list that appends pages.
- Rows without an id (log lines, audit entries, query result rows): build the key from stable fields plus the index.
- Select and tab lists keyed by label.
