<script lang="ts">
  import Self from "./AiMarkdownInline.svelte";
  import type { SafeInline } from "#lib/domain/ai/markdown.ts";

  let { nodes }: { nodes: readonly SafeInline[] } = $props();
</script>

{#each nodes as node, i (i)}
  {#if node.type === "text"}
    {node.text}
  {:else if node.type === "strong"}
    <strong class="font-semibold"><Self nodes={node.children} /></strong>
  {:else if node.type === "em"}
    <em><Self nodes={node.children} /></em>
  {:else if node.type === "code"}
    <code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{node.text}</code>
  {:else if node.type === "link"}
    <a
      href={node.href}
      target="_blank"
      rel="noopener noreferrer"
      class="text-primary underline underline-offset-2"
    >
      <Self nodes={node.children} />
    </a>
  {:else if node.type === "br"}
    <br />
  {/if}
{/each}
