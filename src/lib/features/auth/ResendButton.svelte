<script lang="ts">
  import { enhance } from "$app/forms";
  import { onDestroy } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { outcomeText, type AuthOutcome } from "./outcome.ts";
  import { m } from "#paraglide/messages.js";

  // "Send it again" for an emailed link: a form that posts the address to `action`, then waits 60
  // seconds before it can be pressed again, as the route docs expect. The cooldown is a timer
  // that is cleared when the component goes away.
  let {
    email,
    action,
    label,
    cooldownSeconds = 60,
  }: { email: string; action: string; label: string; cooldownSeconds?: number } = $props();

  let left = $state(0);
  let pending = $state(false);
  let sent = $state(false);
  let problem = $state<string | null>(null);
  let timer: ReturnType<typeof setInterval> | undefined;

  function cool(seconds: number) {
    left = seconds;
    clearInterval(timer);
    timer = setInterval(() => {
      left -= 1;
      if (left <= 0) clearInterval(timer);
    }, 1000);
  }
  onDestroy(() => clearInterval(timer));
</script>

<form
  method="POST"
  {action}
  class="flex flex-col items-start gap-2"
  use:enhance={({ cancel }) => {
    if (pending || left > 0) {
      cancel();
      return;
    }
    pending = true;
    problem = null;
    sent = false;
    return async ({ result }) => {
      pending = false;
      if (result.type === "success") {
        sent = true;
        cool(cooldownSeconds);
      } else if (result.type === "failure") {
        const outcome = (result.data as { outcome?: AuthOutcome } | undefined)?.outcome;
        problem = (outcome && outcomeText(outcome)) ?? m.auth_out_failed();
        if (outcome?.kind === "rate-limited") cool(outcome.retryAfter ?? cooldownSeconds);
      } else {
        problem = m.auth_out_failed();
      }
    };
  }}
>
  <input type="hidden" name="email" value={email} />
  <Button type="submit" variant="outline" size="sm" disabled={pending || left > 0}>
    {left > 0 ? m.auth_resend_in({ seconds: left }) : label}
  </Button>
  <p class="min-h-4 text-xs text-text-secondary" role="status">
    {#if problem}<span class="text-destructive">{problem}</span
      >{:else if sent}{m.auth_resend_done()}{/if}
  </p>
</form>
