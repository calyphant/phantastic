import { untrack } from "svelte";

/**
 * A form field's draft over a stored value (C12). Typing changes the draft. When the stored value
 * changes (another member's save, read back through the socket or a refetch), the draft takes the
 * new value, so a later save never sends back a value nobody here chose. If the draft had been
 * edited away from the old value, `overwritten` says so until `dismiss`, so the person knows
 * their edit was replaced. A refetch that leaves the value alone leaves the draft alone.
 *
 * Call it during component initialisation: it owns an effect.
 */
export function createDraft<T>(stored: () => T) {
  let base = untrack(stored);
  let value = $state(base);
  let overwritten = $state(false);

  $effect.pre(() => {
    const next = stored();
    untrack(() => {
      if (Object.is(next, base)) return;
      if (!Object.is(value, base) && !Object.is(value, next)) overwritten = true;
      value = next;
      base = next;
    });
  });

  return {
    get value() {
      return value;
    },
    set value(next: T) {
      value = next;
    },
    /** Whether a stored change replaced an edit made here. */
    get overwritten() {
      return overwritten;
    },
    dismiss() {
      overwritten = false;
    },
  };
}
