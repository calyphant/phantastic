<script lang="ts">
  import { toast } from "svelte-sonner";
  import { Toaster } from "./index.ts";
</script>

<Toaster />
<button type="button" onclick={() => toast.success("Connection saved")}>Save</button>
