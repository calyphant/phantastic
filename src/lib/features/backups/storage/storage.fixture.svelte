<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import StorageSettingsView from "./StorageSettingsView.svelte";

  let props: ComponentProps<typeof StorageSettingsView> = $props();
  const client = createQueryClient();
</script>

<QueryClientProvider {client}>
  <StorageSettingsView {...props} />
</QueryClientProvider>
