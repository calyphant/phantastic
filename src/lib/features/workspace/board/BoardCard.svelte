<script lang="ts">
  import type { Snippet } from "svelte";
  import * as Card from "#lib/components/ui/card/index.ts";

  // One board card: a heading, its own content (an AsyncView, so it loads and fails alone) and
  // an optional link to the page that holds the whole of it.

  let {
    title,
    description,
    href,
    linkLabel,
    testid,
    children,
  }: {
    title: string;
    description?: string;
    href?: string | null;
    linkLabel?: string;
    testid: string;
    children: Snippet;
  } = $props();

  const id = $props.id();
</script>

<Card.Root data-testid={testid} aria-labelledby="{id}-title" role="region">
  <Card.Header>
    <Card.Title id="{id}-title" class="text-[15px] font-medium">
      <h2>{title}</h2>
    </Card.Title>
    {#if description}<Card.Description>{description}</Card.Description>{/if}
  </Card.Header>
  <Card.Content class="flex flex-col gap-3">
    {@render children()}
  </Card.Content>
  {#if href && linkLabel}
    <Card.Footer class="border-t py-3">
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- built by pathOf -->
      <a class="text-sm font-medium underline-offset-4 hover:underline" {href}>{linkLabel}</a>
    </Card.Footer>
  {/if}
</Card.Root>
