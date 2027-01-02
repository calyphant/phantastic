<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import ImportWizard from "./ImportWizard.svelte";

  let props: ComponentProps<typeof ImportWizard> = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <ImportWizard {...props} />
</QueryClientProvider>
