<script lang="ts">
  import { untrack } from "svelte";
  import { m } from "#paraglide/messages.js";
  import { formatRemaining, localDeadline, type CountdownSource } from "./deadline.ts";

  let {
    source,
    receivedAt,
    onExpire,
  }: {
    source: CountdownSource;
    /** When the answer arrived, on `Date.now()`. Defaults to when the countdown first renders. */
    receivedAt?: number;
    /** Called exactly once per deadline, when it passes. */
    onExpire?: () => void;
  } = $props();

  const mountedAt = Date.now();
  const deadline = $derived(localDeadline(source, receivedAt ?? mountedAt));

  let now = $state(Date.now());
  const remaining = $derived(Math.max(0, deadline - now));
  const expired = $derived(remaining === 0);

  // What a screen reader hears: whole minutes left, so it changes once a minute, then once more
  // under a minute and at the end. The visible timer ticks every second and is not announced.
  const announcement = $derived(
    expired
      ? m.countdown_expired()
      : remaining < 60_000
        ? m.countdown_under_a_minute()
        : m.countdown_minutes_left({ minutes: Math.ceil(remaining / 60_000) })
  );

  $effect(() => {
    // A new deadline (a fresh token) starts a new count with its own expiry call.
    const end = deadline;
    let fired = false;
    const tick = () => {
      // A local, so the effect does not read `now` and rerun (with a fresh `fired`) every tick.
      const at = Date.now();
      now = at;
      if (!fired && at >= end) {
        fired = true;
        clearInterval(timer);
        untrack(() => onExpire?.());
      }
    };
    const timer = setInterval(tick, 1000);
    tick();
    return () => clearInterval(timer);
  });
</script>

<span data-slot="countdown" class="tabular-nums" class:text-muted-foreground={expired}>
  <span aria-hidden="true">{expired ? m.countdown_expired() : formatRemaining(remaining)}</span>
  <span class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
</span>
