<script lang="ts">
  import TreeNode from "./TreeNode.svelte";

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
    value: unknown;
    keyName: string | number | null;
    path: (string | number)[];
    depth: number;
    isRoot?: boolean;
    T: ThemeTokens;
    // Collapse state is lifted to TreeView so the whole tree shares one set
    collapsedKeys: Set<string>;
    onToggle: (path: (string | number)[]) => void;
  }

  let { value, keyName, path, depth, isRoot = false, T, collapsedKeys, onToggle }: Props = $props();

  // ─── Derived ──────────────────────────────────────────────────────────────
  const nt = $derived(nodeType(value));
  const isObj = $derived(nt === "Object");
  const isArr = $derived(nt === "Array");
  const isComplex = $derived(isObj || isArr);
  const childKeys = $derived(
    isArr ? (value as unknown[]).map((_, i) => i) : isObj ? Object.keys(value as object) : []
  );
  const size = $derived(childKeys.length);
  const pathStr = $derived(JSON.stringify(path));
  const isCollapsed = $derived(collapsedKeys.has(pathStr));
  const indent = $derived(depth * 16);

  // ─── Helpers (mirrors Label.tsx / Value.tsx / TextRenderer.tsx) ───────────
  function nodeType(v: unknown): string {
    if (Array.isArray(v)) return "Array";
    if (v !== null && typeof v === "object") return "Object";
    return typeof v;
  }

  // mirrors Label.tsx → getLabelColor
  function labelColor(t: string): string {
    if (t === "Array") return T.type_arr;
    return T.type_obj;
  }

  // mirrors Value.tsx → getValueColor
  function valueColor(v: unknown): string {
    if (v === null || v === undefined) return T.null_c;
    if (typeof v === "number") return T.int;
    if (v === true) return T.bool_t;
    if (v === false) return T.bool_f;
    return T.value;
  }

  // mirrors TextRenderer.tsx
  const URL_RE = /^(https?:\/\/(?:www\.)?|www\.)[a-z0-9][\w.-]*\.[a-z]{2,5}(:\d{1,5})?(\/.*)?$/i;
  const HEX_RE = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
  const RGB_RE = /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/;
  const RGBA_RE = /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*(0|1|0\.\d+)\s*\)$/;

  function isUrl(v: string): boolean {
    return URL_RE.test(v);
  }
  function isColor(v: string): boolean {
    return HEX_RE.test(v) || RGB_RE.test(v) || RGBA_RE.test(v);
  }
</script>

{#if isRoot}
  <!-- Root: skip the label row entirely — mirrors `hideRoot` in JSONTree -->
  {#each childKeys as ck (ck)}
    <TreeNode
      value={(value as Record<string | number, unknown>)[ck]}
      keyName={ck}
      path={[...path, ck]}
      {depth}
      {T}
      {collapsedKeys}
      {onToggle}
    />
  {/each}
{:else}
  <!-- ── Label row ── -->
  <div class="tree-row" style:padding-left="{indent}px">
    <!-- Arrow / spacer -->
    {#if isComplex && size > 0}
      <button
        class="tree-arrow"
        type="button"
        aria-label={isCollapsed ? "Expand" : "Collapse"}
        onclick={() => onToggle(path)}
      >
        <!-- Right-pointing when collapsed, down-pointing when open -->
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          fill="currentColor"
          style:transform={isCollapsed ? "rotate(0deg)" : "rotate(90deg)"}
          style:transition="transform 120ms ease"
        >
          <polygon points="2,1 7,4 2,7" />
        </svg>
      </button>
    {:else}
      <span class="tree-spacer"></span>
    {/if}

    <!-- Key (mirrors Label.tsx) — hover brightens like the React version -->
    {#if keyName !== null}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span
        class="tree-key"
        style:color={labelColor(nt)}
        onclick={() => isComplex && onToggle(path)}
      >
        {keyName}{isComplex ? ":" : ":"}
      </span>
    {/if}

    <!-- Value / inline summary -->
    {#if isComplex}
      {#if isCollapsed || size === 0}
        <!-- Collapsed or empty — show a compact summary -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <span class="tree-summary" onclick={() => size > 0 && onToggle(path)}>
          {isArr ? `[${size} items]` : `{${size} keys}`}
        </span>
      {:else}
        <span class="tree-bracket">{isArr ? "[" : "{"}</span>
      {/if}
    {:else}
      <!-- ── Leaf value (mirrors Value.tsx + TextRenderer.tsx) ── -->
      <span class="tree-value" style:color={valueColor(value)}>
        {#if value === null}
          <span style:color={T.null_c}>null</span>
        {:else if typeof value === "boolean"}
          <span style:color={value ? T.bool_t : T.bool_f}>{String(value)}</span>
        {:else if typeof value === "number"}
          <span style:color={T.int}>{value}</span>
        {:else if typeof value === "string" && isUrl(value)}
          <!-- URL → clickable link, mirrors TextRenderer linkify -->
          <a
            class="tree-link"
            style:color={T.key}
            href={value.startsWith("http") ? value : `https://${value}`}
            target="_blank"
            rel="noopener noreferrer"
            onclick={(e) => e.stopPropagation()}>{value}</a
          >
        {:else if typeof value === "string" && isColor(value)}
          <!-- Color string → swatch + value, mirrors ColorSwatch usage -->
          <span class="tree-color-inline">
            <span class="tree-swatch" style:background={value}></span>{value}
          </span>
        {:else}
          {JSON.stringify(value)}
        {/if}
      </span>
    {/if}
  </div>

  <!-- ── Recursive children ── -->
  {#if isComplex && !isCollapsed && size > 0}
    {#each childKeys as ck (ck)}
      <TreeNode
        value={(value as Record<string | number, unknown>)[ck]}
        keyName={ck}
        path={[...path, ck]}
        depth={depth + 1}
        {T}
        {collapsedKeys}
        {onToggle}
      />
    {/each}

    <!-- Closing bracket row, indented at same level as key row -->
    <div class="tree-row tree-close" style:padding-left="{indent}px">
      <span class="tree-spacer"></span>
      {#if keyName !== null}
        <!-- spacer for the key width — visually aligns the closing bracket -->
        <span class="tree-bracket">{isArr ? "]" : "}"}</span>
      {:else}
        <span class="tree-bracket">{isArr ? "]" : "}"}</span>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .tree-row {
    display: flex;
    align-items: baseline;
    gap: 5px;
    min-height: 22px;
    padding-top: 1px;
    padding-bottom: 1px;
  }

  /* subtle left border that acts as an indent guide on hover */
  .tree-row:hover {
    background: rgba(128, 128, 128, 0.04);
    border-radius: 3px;
  }

  .tree-arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    padding: 0;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--tree-ia, #b9bbbe);
    opacity: 0.7;
    border-radius: 2px;
    transition:
      opacity 120ms ease,
      background 120ms ease;
  }
  .tree-arrow:hover {
    opacity: 1;
    background: rgba(128, 128, 128, 0.15);
  }

  .tree-spacer {
    display: inline-block;
    flex-shrink: 0;
    width: 14px;
    height: 14px;
  }

  /* mirrors Label.tsx — brightens on hover */
  .tree-key {
    flex-shrink: 0;
    font-weight: 600;
    cursor: default;
    transition: filter 0.2s ease-in-out;
  }
  .tree-key:hover {
    filter: brightness(1.5);
  }

  .tree-bracket {
    flex-shrink: 0;
    opacity: 0.5;
    font-weight: 400;
  }

  .tree-summary {
    font-style: italic;
    font-size: 11px;
    opacity: 0.6;
    cursor: pointer;
    padding: 1px 5px;
    border-radius: 3px;
    transition:
      opacity 120ms ease,
      background 120ms ease;
  }
  .tree-summary:hover {
    opacity: 1;
    background: rgba(128, 128, 128, 0.12);
  }

  .tree-value {
    word-break: break-all;
    font-weight: 500;
  }

  /* mirrors TextRenderer link style */
  .tree-link {
    text-decoration: underline;
    pointer-events: all;
  }
  .tree-link:hover {
    filter: brightness(1.3);
  }

  /* mirrors ColorSwatch + StyledRow in TextRenderer.tsx */
  .tree-color-inline {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    vertical-align: middle;
  }
  .tree-swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    border: 1px solid rgba(0, 0, 0, 0.25);
    flex-shrink: 0;
  }

  .tree-close {
    opacity: 0.5;
  }
</style>
