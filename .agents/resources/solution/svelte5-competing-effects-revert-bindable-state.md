---
name: svelte5-competing-effects-revert-bindable-state
description: buttons, presets or checkboxes click without effect and immediately revert → two `$effect` blocks sync a local `$state` and a `$bindable` prop, and the first sees a discrepancy before the parent updates and snaps state back
tags: svelte5, runes, bindable, state, effect, sync, loop, reactivity, presets, checkboxes, race-condition
---

# Competing `$effect` sync loops revert `$bindable` state

## Symptom

A user clicks a preset, "Select all", or a checkbox in a child component. The element flickers or logs the click, but the state reverts to its previous value and the parent never updates.

## Root cause

The child kept a local mirror, `let explicit = $state([...value])`, next to a two-way `value = $bindable([])`, and synchronised them with two effects:

```svelte
// Effect 1: mirror external changes into local state
$effect(() => {
  if (!matches(value, expand(explicit))) explicit = [...value]; // reverts explicit
});
// Effect 2: push local changes out
$effect(() => {
  value = expand(explicit);
});
```

When an action changed `explicit`, Effect 1 ran first. `value` had not been updated yet, so Effect 1 read the difference as a change from the parent and overwrote `explicit` with the old value.

## Fix

Remove the mirror and both effects. Make `$bindable` the single source of truth, mutate it in the event handlers, and compute everything else with `$derived`:

```svelte
<script lang="ts">
  let { value = $bindable<string[]>([]) }: { value: string[] } = $props();
  const enforcing = $derived(parentsEnforcing(value));
  const toggle = (item: string) => (value = toggleItem(value, item));
  const selectAll = () => (value = [...ALL_ITEMS]);
  const clear = () => (value = []);
</script>
```

## Where it recurs

- Reusable multi-selects, filter facets and permission tables whose child computes derived sets (cascaded permissions, transitive prerequisites).
- A child dialog that buffers input locally while supporting `$bindable` two-way sync with the page.
