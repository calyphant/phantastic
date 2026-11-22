<script lang="ts">
  import AlertCircleIcon from "@lucide/svelte/icons/circle-alert";
  import CheckCircleIcon from "@lucide/svelte/icons/circle-check";
  import type { Snippet } from "svelte";

  // A form-level message: an alert for a failure (announced at once), a status for good news.
  let { tone, children }: { tone: "error" | "success"; children: Snippet } = $props();
</script>

<div
  role={tone === "error" ? "alert" : "status"}
  class={[
    "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-[13px]",
    tone === "error"
      ? "border-error-border bg-error-subtle text-foreground"
      : "border-success-border bg-success-subtle text-foreground",
  ]}
>
  {#if tone === "error"}
    <AlertCircleIcon class="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
  {:else}
    <CheckCircleIcon class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
  {/if}
  <div>{@render children()}</div>
</div>
