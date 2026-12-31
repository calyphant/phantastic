<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import MonitoringView from "./MonitoringView.svelte";

  let props: ComponentProps<typeof MonitoringView> = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <MonitoringView {...props} />
</QueryClientProvider>
