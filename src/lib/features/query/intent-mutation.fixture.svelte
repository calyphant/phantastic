<script lang="ts">
  import { QueryClient } from "@tanstack/svelte-query";
  import {
    createIntentMutation,
    type Intent,
    type IntentMutation,
  } from "./intent-mutation.svelte.ts";

  let {
    fn,
    idempotent,
    expose,
  }: {
    fn: (vars: string, intent: Intent) => Promise<string>;
    idempotent: boolean;
    expose: (mutation: IntentMutation<string, string>) => void;
  } = $props();

  const queryClient = new QueryClient();
  // svelte-ignore state_referenced_locally
  const mutation = createIntentMutation(fn, { idempotent, queryClient: () => queryClient });
  // svelte-ignore state_referenced_locally
  expose(mutation);
</script>

<button type="button" disabled={mutation.pending} onclick={() => mutation.submit("click")}>
  Save
</button>
