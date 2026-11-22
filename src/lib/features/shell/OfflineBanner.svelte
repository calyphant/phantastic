<script lang="ts">
  import { m } from "#paraglide/messages.js";
  import { useBanners } from "./banners.svelte.ts";

  // The browser says it is offline: nothing the page sends will arrive until it is back.

  const banners = useBanners();
  let offline = $state(false);

  $effect(() => {
    offline = !navigator.onLine;
    const update = () => (offline = !navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  });

  $effect(() => {
    if (!offline) return;
    return banners?.register({
      id: "offline",
      kind: "offline",
      tone: "warning",
      title: m.banner_offline_title(),
      description: m.banner_offline_body(),
      dismissible: false,
    });
  });
</script>
