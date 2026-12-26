<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import Self from "./AiMarkdown.svelte";
  import AiMarkdownInline from "./AiMarkdownInline.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { parseSafeMarkdown, type SafeBlock } from "#lib/domain/ai/markdown.ts";
  import { m } from "#paraglide/messages.js";

  // Renders untrusted AI markdown via marked.lexer() AST with zero `{@html}` (Phase 7 D23).
  let {
    text,
    blocks: providedBlocks,
    onInsertSql,
  }: {
    text?: string;
    blocks?: readonly SafeBlock[];
    onInsertSql?: (sql: string) => void;
  } = $props();

  const blocks = $derived(providedBlocks ?? parseSafeMarkdown(text ?? ""));
  let copiedIndex = $state<number | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    return () => {
      if (copyTimer) clearTimeout(copyTimer);
    };
  });

  async function copyCode(index: number, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      copiedIndex = index;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copiedIndex = null;
      }, 1500);
    } catch {
      // Clipboard API may be unavailable in insecure contexts; leave button ready.
    }
  }
</script>

<div class="grid gap-3 text-sm leading-relaxed">
  {#each blocks as block, i (i)}
    {#if block.type === "heading"}
      {#if block.depth === 1}
        <h2 class="text-base font-semibold"><AiMarkdownInline nodes={block.children} /></h2>
      {:else if block.depth === 2}
        <h3 class="text-sm font-semibold"><AiMarkdownInline nodes={block.children} /></h3>
      {:else}
        <h4 class="text-sm font-medium"><AiMarkdownInline nodes={block.children} /></h4>
      {/if}
    {:else if block.type === "paragraph"}
      <p><AiMarkdownInline nodes={block.children} /></p>
    {:else if block.type === "code"}
      <div class="overflow-hidden rounded-md border bg-muted">
        <div
          class="flex items-center justify-between border-b px-3 py-1.5 text-xs text-muted-foreground"
        >
          <span class="font-mono">{block.lang || m.ai_code_label()}</span>
          <div class="flex items-center gap-1">
            {#if onInsertSql && (block.lang === "sql" || block.lang === "postgresql" || block.lang === "pgsql")}
              <Button variant="ghost" size="sm" onclick={() => onInsertSql(block.text)}>
                {m.ai_insert_sql()}
              </Button>
            {/if}
            <Button
              variant="ghost"
              size="sm"
              aria-label={copiedIndex === i ? m.ai_copied() : m.ai_copy()}
              onclick={() => copyCode(i, block.text)}
            >
              {#if copiedIndex === i}
                <CheckIcon class="size-3.5" aria-hidden="true" />
                {m.ai_copied()}
              {:else}
                <CopyIcon class="size-3.5" aria-hidden="true" />
                {m.ai_copy()}
              {/if}
            </Button>
          </div>
        </div>
        <pre class="overflow-x-auto p-3 font-mono text-xs"><code>{block.text}</code></pre>
      </div>
    {:else if block.type === "list"}
      {#if block.ordered}
        <ol class="list-decimal space-y-1 pl-5">
          {#each block.items as item, j (j)}
            <li><Self blocks={item} {onInsertSql} /></li>
          {/each}
        </ol>
      {:else}
        <ul class="list-disc space-y-1 pl-5">
          {#each block.items as item, j (j)}
            <li><Self blocks={item} {onInsertSql} /></li>
          {/each}
        </ul>
      {/if}
    {:else if block.type === "blockquote"}
      <blockquote class="border-l-2 border-border pl-3 text-muted-foreground">
        <Self blocks={block.blocks} {onInsertSql} />
      </blockquote>
    {:else if block.type === "table"}
      <div class="overflow-x-auto rounded-md border">
        <table class="w-full text-left text-xs">
          <thead class="border-b bg-muted">
            <tr>
              {#each block.headers as header, h (h)}
                <th class="px-2 py-1.5 font-medium"><AiMarkdownInline nodes={header} /></th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as row, r (r)}
              <tr class="border-b last:border-b-0">
                {#each row as cell, c (c)}
                  <td class="px-2 py-1.5"><AiMarkdownInline nodes={cell} /></td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if block.type === "hr"}
      <hr class="border-border" />
    {/if}
  {/each}
</div>
