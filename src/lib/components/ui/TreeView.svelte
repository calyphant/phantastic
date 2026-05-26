<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';
  import TreeNode from '$lib/components/ui/TreeNode.svelte';

  // ─── Types ────────────────────────────────────────────────────────────────
  interface ThemeTokens {
    bg: string;
    key: string;
    type_arr: string;
    type_obj: string;
    value: string;
    int: string;
    bool_t: string;
    bool_f: string;
    null_c: string;
    divider: string;
    interactive: string;
    text: string;
  }

  interface Props {
    // The parsed JSON value — any type, mirrors JSONTree `data` prop
    data: unknown;
    // Theme token object passed in from the parent page
    theme: ThemeTokens;
  }

  let { data, theme: T }: Props = $props();

  // ─── Collapse state ───────────────────────────────────────────────────────
  // Keyed by JSON.stringify(path) — same scheme as the graph view collapse,
  // so keyboard shortcuts could share state if needed in future.
  let collapsedKeys = $state(new SvelteSet<string>());

  function toggle(path: (string | number)[]) {
    const k = JSON.stringify(path);
    if (collapsedKeys.has(k)) collapsedKeys.delete(k);
    else collapsedKeys.add(k);
    // Re-assign to trigger Svelte 5 reactivity on the Set
    collapsedKeys = new SvelteSet(collapsedKeys);
  }
</script>

<!--
  Mirrors the outer wrapper in TreeView/index.tsx:
    <JSONTree
      hideRoot
      data={JSON.parse(json)}
      theme={{ extend: { overflow:'scroll', height:'100%', ... } }}
    />

  `hideRoot` means the top-level object/array label is suppressed;
  we just render children directly.  The monokai base colors live in
  the CSS vars below so child nodes can inherit them without prop-drilling.
-->
<div
  class="tree-root"
  style="
    background: {T.bg};
    color: {T.text};
    --tree-key: {T.key};
    --tree-arr: {T.type_arr};
    --tree-obj: {T.type_obj};
    --tree-val: {T.value};
    --tree-int: {T.int};
    --tree-bool-t: {T.bool_t};
    --tree-bool-f: {T.bool_f};
    --tree-null: {T.null_c};
    --tree-div: {T.divider};
    --tree-ia: {T.interactive};
  "
>
  {#if data === null || data === undefined}
    <span class="tree-empty">null</span>

  {:else if typeof data !== 'object'}
    <!-- Primitive root — edge case, render directly -->
    <span class="tree-primitive" style="color:{T.value}">{JSON.stringify(data)}</span>

  {:else}
    <!-- hideRoot=true: iterate top-level keys without a root wrapper label -->
    {#each (Array.isArray(data) ? (data as unknown[]).map((_, i) => i) : Object.keys(data as object)) as ck (ck)}
      <TreeNode
        value={(data as Record<string|number, unknown>)[ck]}
        keyName={ck}
        path={[ck]}
        depth={0}
        {T}
        collapsedKeys={collapsedKeys as unknown as Set<string>}
        onToggle={toggle}
      />
    {/each}
  {/if}
</div>

<style>
  /*
    Mirrors the JSONTree theme extension in TreeView/index.tsx:
      base00: theme.GRID_BG_COLOR  (background, set via style prop above)
      overflow: scroll
      height: 100%
      font-family: monospace (react-json-tree default)
  */
  .tree-root {
    width: 100%;
    height: 100%;
    overflow: auto;
    padding: 12px 16px;
    box-sizing: border-box;
    font-family:
      ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas,
      'Liberation Mono', 'Courier New', monospace;
    font-size: 13px;
    font-weight: 500;
    line-height: 1.65;
    /* Scrollbar matches the dark modal style in the React app */
    scrollbar-width: thin;
    scrollbar-color: var(--tree-div) transparent;
  }

  .tree-root::-webkit-scrollbar       { width: 6px; height: 6px; }
  .tree-root::-webkit-scrollbar-track { background: transparent; }
  .tree-root::-webkit-scrollbar-thumb { background: var(--tree-div); border-radius: 3px; }

  .tree-empty,
  .tree-primitive {
    padding: 4px 0;
    display: block;
  }
</style>