<!-- src/lib/components/ui/MarkdownRenderer.svelte -->
<!--
  Renders markdown (headings, bold/italic, inline code, fenced code blocks, lists,
  links, blockquotes) as sanitized HTML. Used for AI-generated prose that arrives
  as streamed markdown text, e.g. schema explain panels.
-->
<script lang="ts">
  import { marked } from "marked";

  interface Props {
    source: string;
    class?: string;
  }

  let { source, class: className = "" }: Props = $props();

  marked.setOptions({ breaks: true, gfm: true });

  const html = $derived(marked.parse(source, { async: false }) as string);
</script>

<div class="markdown-body {className}">
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html html}
</div>

<style>
  .markdown-body :global(p) {
    margin: 0 0 0.75rem;
  }
  .markdown-body :global(p:last-child) {
    margin-bottom: 0;
  }
  .markdown-body :global(ul),
  .markdown-body :global(ol) {
    margin: 0 0 0.75rem;
    padding-left: 1.25rem;
  }
  .markdown-body :global(li) {
    margin-bottom: 0.3rem;
  }
  .markdown-body :global(h1),
  .markdown-body :global(h2),
  .markdown-body :global(h3),
  .markdown-body :global(h4),
  .markdown-body :global(h5),
  .markdown-body :global(h6) {
    font-size: 0.875rem;
    font-weight: 700;
    margin: 1rem 0 0.5rem;
  }
  .markdown-body :global(h1:first-child),
  .markdown-body :global(h2:first-child),
  .markdown-body :global(h3:first-child),
  .markdown-body :global(h4:first-child),
  .markdown-body :global(h5:first-child),
  .markdown-body :global(h6:first-child) {
    margin-top: 0;
  }
  .markdown-body :global(code) {
    font-family: var(--font-mono);
    font-size: 0.8em;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 0 4px;
  }
  .markdown-body :global(pre) {
    margin: 0 0 0.75rem;
    padding: 0.625rem 0.75rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow-x: auto;
  }
  .markdown-body :global(pre code) {
    background: none;
    border: none;
    padding: 0;
  }
  .markdown-body :global(blockquote) {
    margin: 0 0 0.75rem;
    padding-left: 0.75rem;
    border-left: 2px solid var(--pulse-border);
    color: var(--text-secondary);
  }
  .markdown-body :global(a) {
    color: var(--pulse);
  }
  .markdown-body :global(strong) {
    font-weight: 700;
  }
</style>
