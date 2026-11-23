<script lang="ts">
  import * as Avatar from "#lib/components/ui/avatar/index.ts";

  // A member's picture, or their initials when there is none (`avatar_url: null`). The name is
  // read beside it, so the picture itself is decorative.

  let {
    name,
    url,
    size = "size-8",
  }: { name: string; url: string | null; size?: string } = $props();

  const initials = $derived(
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "?"
  );
</script>

<Avatar.Root class={size} aria-hidden="true">
  {#if url}<Avatar.Image src={url} alt="" />{/if}
  <Avatar.Fallback class="text-xs">{initials}</Avatar.Fallback>
</Avatar.Root>
