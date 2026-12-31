<script lang="ts">
  import { QueryClientProvider } from "@tanstack/svelte-query";
  import type { ComponentProps } from "svelte";
  import { createQueryClient } from "#lib/features/query/client.ts";
  import { setPanelHost } from "#lib/features/shell/panel.svelte.ts";
  import BackupsView from "./BackupsView.svelte";

  let props: ComponentProps<typeof BackupsView> = $props();
  const client = createQueryClient();
  setPanelHost();
</script>

<QueryClientProvider {client}>
  <BackupsView {...props} />
</QueryClientProvider>
