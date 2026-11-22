<script lang="ts">
  import { useBanners } from "./banners.svelte.ts";

  // A dismissible banner registered the way a page's own source does.
  const banners = useBanners();
  $effect(() =>
    banners?.register({
      id: "limit",
      kind: "plan_limit",
      tone: "warning",
      title: "Plan limit reached.",
      dismissible: true,
    })
  );
</script>
