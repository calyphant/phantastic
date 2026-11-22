<script lang="ts">
  import * as Alert from "./index.ts";
  import type { AlertVariant } from "./alert.svelte";

  let { variant }: { variant: AlertVariant } = $props();
</script>

<Alert.Root {variant}>
  <Alert.Title>Backup failed</Alert.Title>
  <Alert.Description>The last backup did not finish.</Alert.Description>
</Alert.Root>
