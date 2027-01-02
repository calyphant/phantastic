<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import RestoreWizard from "./RestoreWizard.svelte";

  let props: ComponentProps<typeof RestoreWizard> = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <RestoreWizard {...props} />
</QueryClientProvider>
