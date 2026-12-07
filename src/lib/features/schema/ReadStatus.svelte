<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";

  // The state of a read an editor's field depends on (the roles for a grant, the functions for a
  // trigger, the keys that point at a table it would drop). The field itself only lists what
  // arrived, so without this a failed or unfinished read looks like an empty list: "No results"
  // where there are roles, or no warning where tables depend on the one being dropped (C24, C43).
  // A disabled query (`enabled: false`) is neither loading nor failed, so it shows nothing.

  let {
    query,
    what,
    testid,
  }: {
    query: { isLoading: boolean; isError: boolean; refetch: () => unknown };
    /** What the read lists, in the plural, such as "roles". */
    what: string;
    testid?: string;
  } = $props();
</script>

{#if query.isError}
  <p
    class="flex flex-wrap items-center gap-2 text-xs text-destructive"
    role="alert"
    data-testid={testid}
    data-state="error"
  >
    {m.schema_read_failed({ what })}
    <Button variant="outline" size="sm" onclick={() => void query.refetch()}>
      {m.state_retry()}
    </Button>
  </p>
{:else if query.isLoading}
  <p
    class="flex items-center gap-2 text-xs text-text-secondary"
    role="status"
    data-testid={testid}
    data-state="loading"
  >
    <LoaderCircleIcon class="size-3 animate-spin" aria-hidden="true" />
    {m.schema_read_loading({ what })}
  </p>
{/if}
