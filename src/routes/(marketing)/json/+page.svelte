<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';

  // ─── Types ────────────────────────────────────────────────────────────────
  type NodeRow = {
    key: string | null;
    value: string | number | boolean | null;
    type: string;
    childrenCount?: number;
  };

  type GraphNode = {
    id: string;
    rows: NodeRow[];
    width: number;
    height: number;
    x: number;
    y: number;
    path: (string | number)[];
  };

  type GraphEdge = {
    id: string;
    from: string;
    to: string;
    label: string | null;
  };

  type ElkNode = {
    id: string;
    width: number;
    height: number;
    x?: number;
    y?: number;
    children?: ElkNode[];
    edges?: ElkEdge[];
    layoutOptions?: Record<string, string>;
  };

  type ElkEdge = {
    id: string;
    sources: string[];
    targets: string[];
    sections?: Array<{
      startPoint: { x: number; y: number };
      endPoint: { x: number; y: number };
      bendPoints?: Array<{ x: number; y: number }>;
    }>;
    labels?: Array<{ text: string; x?: number; y?: number; width?: number; height?: number }>;
  };

  // ─── Constants ───────────────────────────────────────────────────────────
  const ROW_H = 30;
  const PAD_X = 14;
  const CHAR_W = 7.2;
  const MIN_W = 80;
  const MAX_W = 420;

  const DARK = {
    bg: '#0e0e0f',
    grid1: '#1a1a1b',
    grid2: '#161617',
    nodeFill: '#1c1c1e',
    nodeStroke: '#2e2e30',
    nodeStrokeHover: '#3b82f6',
    divider: '#2a2a2c',
    key: '#59b8ff',
    value: '#c9d1d9',
    int: '#e8c479',
    bool_t: '#00dc7d',
    bool_f: '#f85c50',
    null_c: '#6e7681',
    type_c: '#a78bfa',
    edge: '#303035',
    edgeHover: '#3b82f6',
    text: '#c9d1d9',
    overlay: 'rgba(14,14,15,0.85)',
    spinner: '#3b82f6',
    toolbar: '#111113',
    toolbarBorder: '#222224',
    input: '#18181a',
    inputBorder: '#2e2e30',
    modalBg: '#141416',
    modalBorder: '#252528',
    scrollbar: '#2e2e30',
  };

  const LIGHT = {
    bg: '#f8f8f9',
    grid1: '#e8e8ec',
    grid2: '#efeff2',
    nodeFill: '#ffffff',
    nodeStroke: '#d1d5db',
    nodeStrokeHover: '#2563eb',
    divider: '#e5e7eb',
    key: '#6d28d9',
    value: '#374151',
    int: '#b45309',
    bool_t: '#15803d',
    bool_f: '#dc2626',
    null_c: '#9ca3af',
    type_c: '#7c3aed',
    edge: '#cbd5e1',
    edgeHover: '#2563eb',
    text: '#374151',
    overlay: 'rgba(248,248,249,0.85)',
    spinner: '#2563eb',
    toolbar: '#ffffff',
    toolbarBorder: '#e5e7eb',
    input: '#f3f4f6',
    inputBorder: '#d1d5db',
    modalBg: '#ffffff',
    modalBorder: '#e5e7eb',
    scrollbar: '#d1d5db',
  };

  // ─── State ────────────────────────────────────────────────────────────────
  let darkMode = $state(true);
  let T = $derived(darkMode ? DARK : LIGHT);

  let jsonInput = $state(`{
  "project": "JSON Graph",
  "version": "2.0",
  "author": { "name": "Victor", "role": "Developer" },
  "features": ["pan", "zoom", "collapse", "search"],
  "stats": { "nodes": 42, "edges": 18, "depth": 5 },
  "config": {
    "layout": "RIGHT",
    "theme": "dark",
    "maxNodes": 1500
  }
}`);

  let parseError = $state('');
  let loading = $state(false);
  let nodes = $state<GraphNode[]>([]);
  let edges = $state<GraphEdge[]>([]);
  let elkEdges = $state<ElkEdge[]>([]);

  // Camera
  let tx = $state(0);
  let ty = $state(0);
  let scale = $state(1);
  let panning = $state(false);
  let panStart = $state({ x: 0, y: 0, tx: 0, ty: 0 });

  // Layout direction
  type Direction = 'RIGHT' | 'DOWN' | 'LEFT' | 'UP';
  let direction = $state<Direction>('RIGHT');

  // Collapse
  let collapsed = new SvelteSet<string>();

  // Selected node modal
  let selectedNode = $state<GraphNode | null>(null);
  let modalOpen = $state(false);

  // Search
  let searchQuery = $state('');
  let searchOpen = $state(false);

  // SVG container
  let svgEl = $state<SVGSVGElement | null>(null);
  let containerEl = $state<HTMLDivElement | null>(null);

  // Hovered edge/node
  let hoveredEdge = $state<string | null>(null);
  let hoveredNode = $state<string | null>(null);

  // ELK instance
  let elk: unknown = null;

  // ─── Derived: visible nodes/edges after collapse ──────────────────────────
  let visibleNodes = $derived.by(() => {
    if (collapsed.size === 0) return nodes;
    const hidden = new SvelteSet<string>();
    for (const n of nodes) {
      for (const key of collapsed) {
        const prefix = JSON.parse(key) as (string | number)[];
        if (isPathHidden(prefix, n.path)) {
          hidden.add(n.id);
          break;
        }
      }
    }
    return nodes.filter(n => !hidden.has(n.id));
  });

  let visibleEdges = $derived.by(() => {
    const visIds = new SvelteSet(visibleNodes.map(n => n.id));
    return edges.filter(e => visIds.has(e.from) && visIds.has(e.to));
  });

  let searchMatches = $derived.by(() => {
    if (!searchQuery.trim()) return new SvelteSet<string>();
    const q = searchQuery.toLowerCase();
    const matches = new SvelteSet<string>();
    for (const n of visibleNodes) {
      for (const row of n.rows) {
        const k = row.key?.toLowerCase() ?? '';
        const v = String(row.value ?? '').toLowerCase();
        if (k.includes(q) || v.includes(q)) { matches.add(n.id); break; }
      }
    }
    return matches;
  });

  // ─── Helpers ──────────────────────────────────────────────────────────────
  function isPathHidden(prefix: (string|number)[], path: (string|number)[]): boolean {
    if (prefix.length > path.length) return false;
    for (let i = 0; i < prefix.length; i++) {
      if (prefix[i] !== path[i]) return false;
    }
    return prefix.length <= path.length && prefix.length > 0;
  }

  function pathKey(path: (string|number)[]): string {
    return JSON.stringify(path);
  }

  function measureText(text: string): number {
    return Math.min(MAX_W, Math.max(MIN_W, text.length * CHAR_W + PAD_X * 2));
  }

  function nodeWidth(rows: NodeRow[]): number {
    let max = MIN_W;
    for (const r of rows) {
      const k = r.key ? `${r.key}: ` : '';
      const v = r.type === 'object' ? `{${r.childrenCount} keys}` :
                r.type === 'array'  ? `[${r.childrenCount} items]` :
                String(r.value ?? 'null');
      max = Math.max(max, measureText(k + v));
    }
    return max;
  }

  function valueColor(row: NodeRow): string {
    if (row.value === null) return T.null_c;
    if (row.type === 'number') return T.int;
    if (row.type === 'boolean') return row.value ? T.bool_t : T.bool_f;
    if (row.type === 'object') return T.type_c;
    if (row.type === 'array') return T.type_c;
    return T.value;
  }

  function rowText(row: NodeRow): string {
    if (row.type === 'object') return `{${row.childrenCount ?? 0} keys}`;
    if (row.type === 'array') return `[${row.childrenCount ?? 0} items]`;
    if (row.value === null) return 'null';
    if (typeof row.value === 'string') return `"${row.value}"`;
    return String(row.value);
  }

  // ─── Parser ───────────────────────────────────────────────────────────────
  function parseJson(json: string): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const parsed = JSON.parse(json);
    const outNodes: GraphNode[] = [];
    const outEdges: GraphEdge[] = [];
    let nid = 1;
    let eid = 1;

    function traverse(
      val: unknown,
      parentId: string | null,
      edgeLabel: string | null,
      path: (string | number)[]
    ): string {
      const id = String(nid++);

      if (Array.isArray(val)) {
        const rows: NodeRow[] = [{
          key: null,
          value: `[${val.length} items]`,
          type: 'array',
          childrenCount: val.length,
        }];
        const w = nodeWidth(rows);
        outNodes.push({ id, rows, width: w, height: ROW_H + 6, x: 0, y: 0, path });
        if (parentId) {
          outEdges.push({ id: String(eid++), from: parentId, to: id, label: edgeLabel });
        }
        val.forEach((item, i) => {
          traverse(item, id, String(i), [...path, i]);
        });
        return id;
      }

      if (val !== null && typeof val === 'object') {
        const entries = Object.entries(val as Record<string, unknown>);
        const rows: NodeRow[] = entries.map(([k, v]) => {
          if (Array.isArray(v)) return { key: k, value: null, type: 'array', childrenCount: v.length };
          if (v !== null && typeof v === 'object') return { key: k, value: null, type: 'object', childrenCount: Object.keys(v).length };
          return { key: k, value: v as NodeRow['value'], type: typeof v };
        });
        const w = nodeWidth(rows);
        const h = rows.length * ROW_H;
        outNodes.push({ id, rows, width: w, height: h, x: 0, y: 0, path });
        if (parentId) {
          outEdges.push({ id: String(eid++), from: parentId, to: id, label: edgeLabel });
        }
        entries.forEach(([k, v]) => {
          if (Array.isArray(v) || (v !== null && typeof v === 'object')) {
            traverse(v, id, k, [...path, k]);
          }
        });
        return id;
      }

      // Primitive
      const rows: NodeRow[] = [{ key: null, value: val as NodeRow['value'], type: typeof val }];
      const w = nodeWidth(rows);
      outNodes.push({ id, rows, width: w, height: ROW_H + 6, x: 0, y: 0, path });
      if (parentId) {
        outEdges.push({ id: String(eid++), from: parentId, to: id, label: edgeLabel });
      }
      return id;
    }

    traverse(parsed, null, null, []);
    return { nodes: outNodes, edges: outEdges };
  }

  // ─── ELK Layout ───────────────────────────────────────────────────────────
  async function layout(ns: GraphNode[], es: GraphEdge[], dir: Direction) {
    if (!elk || ns.length === 0) return;

    const dirMap: Record<Direction, string> = {
      RIGHT: 'RIGHT', LEFT: 'LEFT', DOWN: 'DOWN', UP: 'UP'
    };

    const graph: ElkNode = {
      id: 'root',
      width: 0,
      height: 0,
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': dirMap[dir],
        'elk.layered.spacing.nodeNodeBetweenLayers': '60',
        'elk.spacing.nodeNode': '24',
        'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
        'elk.layered.compaction.postCompaction.strategy': 'EDGE_LENGTH',
        'elk.edgeLabels.placement': 'TAIL',
        'elk.layered.edgeLabels.sideSelection': 'SMART_DOWN',
      },
      children: ns.map(n => ({ id: n.id, width: n.width, height: n.height })),
      edges: es.map(e => ({
        id: e.id,
        sources: [e.from],
        targets: [e.to],
        labels: e.label ? [{ text: e.label, width: e.label.length * 6.5 + 8, height: 14 }] : [],
      })),
    };

    const result = await (elk as unknown as { layout: (graph: ElkNode) => Promise<ElkNode> }).layout(graph);

    // Apply positions back
    const posMap = new SvelteMap<string, { x: number; y: number }>();
    for (const child of result.children ?? []) {
      posMap.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });
    }

    nodes = ns.map(n => {
      const pos = posMap.get(n.id);
      return pos ? { ...n, x: pos.x, y: pos.y } : n;
    });

    elkEdges = result.edges ?? [];
  }

  // ─── Build graph path (SVG) from ELK edge sections ────────────────────────
  function edgePath(edge: ElkEdge): string {
    const sec = edge.sections?.[0];
    if (!sec) return '';
    const pts: { x: number; y: number }[] = [
      sec.startPoint,
      ...(sec.bendPoints ?? []),
      sec.endPoint,
    ];
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const mx = (prev.x + curr.x) / 2;
      const my = (prev.y + curr.y) / 2;
      if (i === 1) d += ` Q ${prev.x} ${prev.y} ${mx} ${my}`;
      else d += ` Q ${prev.x} ${prev.y} ${mx} ${my}`;
    }
    d += ` L ${pts[pts.length - 1].x} ${pts[pts.length - 1].y}`;
    return d;
  }

  function arrowHead(edge: ElkEdge): { x: number; y: number; angle: number } | null {
    const sec = edge.sections?.[0];
    if (!sec) return null;
    const end = sec.endPoint;
    const pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
    const prev = pts[pts.length - 2] ?? pts[0];
    const angle = Math.atan2(end.y - prev.y, end.x - prev.x) * (180 / Math.PI);
    return { x: end.x, y: end.y, angle };
  }

  // ─── Run layout whenever visible nodes/edges or direction change ──────────
  let layoutDebounce: ReturnType<typeof setTimeout>;

  async function runLayout() {
    if (!elk) return;
    loading = true;
    await tick();
    clearTimeout(layoutDebounce);
    layoutDebounce = setTimeout(async () => {
      await layout(visibleNodes, visibleEdges, direction);
      loading = false;
      await tick();
      fitView();
    }, 60);
  }

  // ─── Camera controls ──────────────────────────────────────────────────────
  function fitView() {
    if (!containerEl || visibleNodes.length === 0) return;
    const cw = containerEl.clientWidth;
    const ch = containerEl.clientHeight;
    const xs = visibleNodes.map(n => n.x);
    const ys = visibleNodes.map(n => n.y);
    const x2s = visibleNodes.map(n => n.x + n.width);
    const y2s = visibleNodes.map(n => n.y + n.height);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const maxX = Math.max(...x2s);
    const maxY = Math.max(...y2s);
    const gw = maxX - minX;
    const gh = maxY - minY;
    if (gw === 0 || gh === 0) return;
    const pad = 60;
    const s = Math.min((cw - pad * 2) / gw, (ch - pad * 2) / gh, 1.4);
    scale = s;
    tx = (cw - gw * s) / 2 - minX * s;
    ty = (ch - gh * s) / 2 - minY * s;
  }

  function zoomAt(cx: number, cy: number, delta: number) {
    const factor = delta > 0 ? 1.12 : 0.89;
    const newScale = Math.min(4, Math.max(0.1, scale * factor));
    tx = cx - (cx - tx) * (newScale / scale);
    ty = cy - (cy - ty) * (newScale / scale);
    scale = newScale;
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    const rect = containerEl!.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, -e.deltaY);
  }

  function onPointerDown(e: PointerEvent) {
    if ((e.target as Element).closest('.node-foreign, .collapse-btn, .modal-overlay')) return;
    panning = true;
    panStart = { x: e.clientX, y: e.clientY, tx, ty };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent) {
    if (!panning) return;
    tx = panStart.tx + (e.clientX - panStart.x);
    ty = panStart.ty + (e.clientY - panStart.y);
  }

  function onPointerUp() { panning = false; }

  // ─── Collapse ─────────────────────────────────────────────────────────────
  function toggleCollapse(path: (string|number)[]) {
    const key = pathKey(path);
    const next = new SvelteSet(collapsed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    collapsed = next;
  }

  function isCollapsed(path: (string|number)[]): boolean {
    return collapsed.has(pathKey(path));
  }

  // ─── Parse + Layout trigger ───────────────────────────────────────────────
  async function rebuild() {
    parseError = '';
    try {
      const g = parseJson(jsonInput);
      nodes = g.nodes;
      edges = g.edges;
      collapsed = new SvelteSet();
      await runLayout();
    } catch (e: unknown) {
      parseError = e instanceof Error ? e.message : String(e);
      loading = false;
    }
  }

  $effect(() => {
    // Whenever visible nodes/edges change (collapse toggle), re-layout
    void visibleNodes;
    void visibleEdges;
    if (elk && nodes.length > 0) {
      runLayout();
    }
  });

  $effect(() => {
    void direction;
    if (elk && nodes.length > 0) {
      runLayout();
    }
  });

  // ─── Mount ────────────────────────────────────────────────────────────────
  onMount(() => {
    // Dynamically import ELK (must be installed: npm i elkjs)
    (async () => {
      try {
        const ELK = (await import('elkjs/lib/elk.bundled.js')).default;
        elk = new ELK();
      } catch {
        // Fallback: try the web worker version
        try {
          const ELK = (await import('elkjs')).default;
          elk = new ELK();
        } catch {
          parseError = 'elkjs not installed. Run: pnpm i elkjs';
          return;
        }
      }
      await rebuild();
    })();

    const unsubscribe = () => window.removeEventListener('resize', fitView);
    window.addEventListener('resize', fitView);
    return unsubscribe;
  });

  // ─── Node click → modal ───────────────────────────────────────────────────
  function openNode(node: GraphNode) {
    selectedNode = node;
    modalOpen = true;
  }

  function jsonPath(path: (string|number)[]): string {
    if (path.length === 0) return '$';
    return '$' + path.map(s => typeof s === 'number' ? `[${s}]` : `["${s}"]`).join('');
  }

  // ─── Color for URL detection ──────────────────────────────────────────────
  const URL_RE = /^https?:\/\//i;
  const HEX_RE = /^#[0-9a-f]{3,6}$/i;

  function isUrl(v: string) { return URL_RE.test(v); }
  function isHex(v: string) { return HEX_RE.test(v); }
</script>

<!-- ─── Markup ─────────────────────────────────────────────────────────────── -->
<div
  class="root"
  style="
    --bg:{T.bg};--grid1:{T.grid1};--grid2:{T.grid2};
    --toolbar:{T.toolbar};--tborder:{T.toolbarBorder};
    --text:{T.text};--input:{T.input};--iborder:{T.inputBorder};
    --spinner:{T.spinner};--overlay:{T.overlay};
    --edge:{T.edge};--modal:{T.modalBg};--mborder:{T.modalBorder};
    --scroll:{T.scrollbar};
  "
>

  <!-- Toolbar -->
  <header class="toolbar">
    <div class="tb-left">
      <span class="logo">⬡ JsonGraph</span>

      <div class="dir-group">
        {#each (['RIGHT','DOWN','LEFT','UP'] as Direction[]) as d (d)}
          <button
            class="dir-btn"
            class:active={direction === d}
            onclick={() => { direction = d; }}
            title={`Layout ${d}`}
          >
            {d === 'RIGHT' ? '→' : d === 'DOWN' ? '↓' : d === 'LEFT' ? '←' : '↑'}
          </button>
        {/each}
      </div>
    </div>

    <div class="tb-right">
      {#if searchOpen}
        <input
          class="search-input"
          type="text"
          placeholder="Search nodes…"
          bind:value={searchQuery}
          autofocus
          onkeydown={e => e.key === 'Escape' && (searchOpen = false, searchQuery = '')}
        />
      {/if}
      <button class="icon-btn" onclick={() => { searchOpen = !searchOpen; if (!searchOpen) searchQuery = ''; }} title="Search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
      </button>
      <button class="icon-btn" onclick={fitView} title="Fit view">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
      </button>
      <button class="icon-btn" onclick={() => zoomAt(containerEl!.clientWidth/2, containerEl!.clientHeight/2, 1)} title="Zoom in">+</button>
      <button class="icon-btn" onclick={() => zoomAt(containerEl!.clientWidth/2, containerEl!.clientHeight/2, -1)} title="Zoom out">−</button>
      <button class="icon-btn" onclick={() => { darkMode = !darkMode; }} title="Toggle theme">
        {darkMode ? '☀' : '☾'}
      </button>
    </div>
  </header>

  <!-- Main split -->
  <div class="body">

    <!-- Editor panel -->
    <div class="editor-panel">
      <div class="editor-label">JSON INPUT</div>
      <textarea
        class="editor"
        bind:value={jsonInput}
        spellcheck={false}
      ></textarea>
      <button class="run-btn" onclick={rebuild}>
        Render Graph
      </button>
      {#if parseError}
        <div class="error-banner">{parseError}</div>
      {/if}
      <div class="editor-stats">
        {visibleNodes.length} nodes · {visibleEdges.length} edges
        {#if searchQuery && searchMatches.size > 0}
          · <span style="color:{T.bool_t}">{searchMatches.size} matches</span>
        {/if}
      </div>
    </div>

    <!-- Canvas -->
    <div
      class="canvas-wrap"
      bind:this={containerEl}
      onwheel={onWheel}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      style="cursor:{panning ? 'grabbing' : 'grab'}"
    >

      <!-- Loading overlay -->
      {#if loading}
        <div class="loading-overlay">
          <div class="spinner"></div>
        </div>
      {/if}

      <svg
        bind:this={svgEl}
        class="graph-svg"
        style="transform: translate({tx}px,{ty}px) scale({scale}); transform-origin: 0 0;"
      >
        <defs>
          <marker id="arrow-d" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill={T.edge} />
          </marker>
          <marker id="arrow-h" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
            <path d="M0,0 L0,6 L8,3 z" fill={T.edgeHover} />
          </marker>
        </defs>

        <!-- Edges -->
        <g class="edges">
          {#each elkEdges as ee (ee.id)}
            {@const hovered_e = hoveredEdge === ee.id}
            {@const path = edgePath(ee)}
            {@const _arrow = arrowHead(ee)}
            {@const label = ee.labels?.[0]}
            {#if path}
              <path
                d={path}
                fill="none"
                stroke={hovered_e ? T.edgeHover : T.edge}
                stroke-width={hovered_e ? 1.8 : 1.2}
                marker-end={hovered_e ? 'url(#arrow-h)' : 'url(#arrow-d)'}
                class="edge-path"
                onmouseenter={() => hoveredEdge = ee.id}
                onmouseleave={() => hoveredEdge = null}
              />
              {#if label?.text}
                <text
                  x={label.x ?? 0}
                  y={(label.y ?? 0) + 10}
                  class="edge-label"
                  style="fill:{hovered_e ? T.edgeHover : T.null_c}"
                >{label.text}</text>
              {/if}
            {/if}
          {/each}
        </g>

        <!-- Nodes -->
        <g class="nodes">
          {#each visibleNodes as node, _nodeIdx (node.id)}
            {@const isHov = hoveredNode === node.id}
            {@const isMatch = searchMatches.has(node.id)}
            <g
              transform="translate({node.x},{node.y})"
              class="node-g"
              role="button"
              tabindex="0"
              onclick={() => openNode(node)}
              onkeydown={e => e.key === 'Enter' && openNode(node)}
              onmouseenter={() => hoveredNode = node.id}
              onmouseleave={() => hoveredNode = null}
            >
              <!-- Node background rect -->
              <rect
                width={node.width}
                height={node.height}
                rx="6"
                fill={T.nodeFill}
                stroke={isMatch ? T.bool_t : isHov ? T.nodeStrokeHover : T.nodeStroke}
                stroke-width={isHov || isMatch ? 1.5 : 1}
                filter={isHov ? 'url(#shadow)' : ''}
              />

              <!-- Rows via foreignObject -->
              <foreignObject
                class="node-foreign"
                width={node.width}
                height={node.height}
                style="overflow:hidden;border-radius:6px;"
              >
                <div class="node-rows" style="--key:{T.key};--val:{T.value};--div:{T.divider};--text:{T.text}">
                  {#each node.rows as row, ri (ri)}
                    {@const isContainer = (row.type === 'object' || row.type === 'array') && (row.childrenCount ?? 0) > 0}
                    {@const rowPath = row.key != null ? [...node.path, row.key] : null}
                    {@const rowCollapsed = rowPath ? isCollapsed(rowPath) : false}
                    {@const vcolor = valueColor(row)}
                    <div
                      class="node-row"
                      class:last={ri === node.rows.length - 1}
                      style="border-bottom-color:{T.divider}"
                    >
                      {#if isContainer && rowPath}
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <!-- svelte-ignore a11y_no_static_element_interactions -->
                        <span
                          class="collapse-btn"
                          on:click|stopPropagation={() => toggleCollapse(rowPath)}
                          title={rowCollapsed ? 'Expand' : 'Collapse'}
                        >{rowCollapsed ? '+' : '−'}</span>
                      {/if}
                      {#if row.key !== null}
                        <span class="row-key" style="color:{T.key}">{row.key}:</span>
                      {/if}
                      <span class="row-val" style="color:{vcolor}">
                          {#if typeof row.value === 'string' && isUrl(row.value)}
                          <a href={row.value} target="_blank" rel="noreferrer" style="color:{T.key};text-decoration:underline" on:click|stopPropagation={() => {}}>{row.value}</a>
                        {:else if typeof row.value === 'string' && isHex(row.value)}
                          <span class="color-swatch" style="background:{row.value}"></span>{row.value}
                        {:else}
                          {rowText(row)}
                        {/if}
                      </span>
                    </div>
                  {/each}
                </div>
              </foreignObject>
            </g>
          {/each}
        </g>

        <defs>
          <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="rgba(0,0,0,0.35)" flood-opacity="1"/>
          </filter>
        </defs>
      </svg>

      <!-- Empty state -->
      {#if !loading && visibleNodes.length === 0 && !parseError}
        <div class="empty-state">
          <div class="empty-icon">⬡</div>
          <p>Paste JSON and click <strong>Render Graph</strong></p>
        </div>
      {/if}
    </div>
  </div>

  <!-- Node Modal -->
  {#if modalOpen && selectedNode}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="modal-overlay" on:click={() => modalOpen = false}>
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="modal" on:click|stopPropagation>
        <div class="modal-header">
          <span class="modal-title">Node Content</span>
          <button class="icon-btn" onclick={() => modalOpen = false}>✕</button>
        </div>

        <div class="modal-section">
          <div class="modal-row-hd">
            <span>JSON Path</span>
            <button class="copy-btn" onclick={() => navigator.clipboard.writeText(jsonPath(selectedNode!.path))}>Copy</button>
          </div>
          <pre class="modal-code">{jsonPath(selectedNode.path)}</pre>
        </div>

        <div class="modal-section">
          <div class="modal-row-hd">
            <span>Content</span>
            <button class="copy-btn" onclick={() => {
              const obj: Record<string,unknown> = {};
              for (const r of selectedNode!.rows) {
                if (r.key) obj[r.key] = r.value;
              }
              navigator.clipboard.writeText(JSON.stringify(obj, null, 2));
            }}>Copy</button>
          </div>
          <pre class="modal-code">{#each selectedNode.rows as r (r.key || r.type)}
  {@const txt = r.key !== null ? `${r.key}: ${rowText(r)}` : rowText(r)}
  {txt}
{/each}</pre>
        </div>

        <div class="modal-section">
          <div class="modal-row-hd"><span>Type breakdown</span></div>
          <div class="modal-types">
            {#each selectedNode.rows as r (r.key || r.type)}
              {#if r.key !== null}
                <div class="type-pill">
                  <span style="color:{T.key}">{r.key}</span>
                  <span class="type-badge">{r.type}</span>
                </div>
              {/if}
            {/each}
          </div>
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100vh;
    background: var(--bg);
    color: var(--text);
    font-family: 'JetBrains Mono', 'Fira Code', 'Cascadia Code', ui-monospace, monospace;
    font-size: 13px;
    overflow: hidden;
  }

  /* ── Toolbar ── */
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 46px;
    padding: 0 16px;
    background: var(--toolbar);
    border-bottom: 1px solid var(--tborder);
    flex-shrink: 0;
    gap: 12px;
    z-index: 10;
  }
  .tb-left, .tb-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .logo {
    font-weight: 700;
    font-size: 14px;
    letter-spacing: -0.02em;
    opacity: 0.9;
    margin-right: 8px;
  }
  .dir-group {
    display: flex;
    border: 1px solid var(--iborder);
    border-radius: 6px;
    overflow: hidden;
  }
  .dir-btn {
    background: transparent;
    border: none;
    border-right: 1px solid var(--iborder);
    color: var(--text);
    cursor: pointer;
    padding: 4px 10px;
    font-size: 13px;
    opacity: 0.5;
    transition: opacity 0.15s, background 0.15s;
  }
  .dir-btn:last-child { border-right: none; }
  .dir-btn:hover { opacity: 0.85; background: rgba(128,128,128,0.1); }
  .dir-btn.active { opacity: 1; background: rgba(59,130,246,0.18); color: #3b82f6; }

  .icon-btn {
    background: transparent;
    border: 1px solid var(--iborder);
    border-radius: 6px;
    color: var(--text);
    cursor: pointer;
    padding: 5px 9px;
    font-size: 13px;
    opacity: 0.7;
    transition: opacity 0.15s, background 0.15s;
    display: flex; align-items: center;
  }
  .icon-btn:hover { opacity: 1; background: rgba(128,128,128,0.1); }

  .search-input {
    background: var(--input);
    border: 1px solid var(--iborder);
    border-radius: 6px;
    color: var(--text);
    font-family: inherit;
    font-size: 13px;
    padding: 5px 10px;
    outline: none;
    width: 200px;
    transition: border-color 0.15s;
  }
  .search-input:focus { border-color: #3b82f6; }

  /* ── Body ── */
  .body {
    display: flex;
    flex: 1;
    overflow: hidden;
  }

  /* ── Editor panel ── */
  .editor-panel {
    display: flex;
    flex-direction: column;
    width: 280px;
    min-width: 220px;
    flex-shrink: 0;
    border-right: 1px solid var(--tborder);
    background: var(--toolbar);
    padding: 12px;
    gap: 8px;
  }
  .editor-label {
    font-size: 10px;
    letter-spacing: 0.1em;
    opacity: 0.4;
    font-weight: 600;
  }
  .editor {
    flex: 1;
    background: var(--input);
    border: 1px solid var(--iborder);
    border-radius: 6px;
    color: var(--text);
    font-family: inherit;
    font-size: 12px;
    line-height: 1.6;
    padding: 10px;
    resize: none;
    outline: none;
    transition: border-color 0.15s;
    min-height: 0;
  }
  .editor:focus { border-color: #3b82f6; }

  .run-btn {
    background: #3b82f6;
    border: none;
    border-radius: 6px;
    color: #fff;
    cursor: pointer;
    font-family: inherit;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.03em;
    padding: 8px 0;
    transition: background 0.15s, transform 0.1s;
  }
  .run-btn:hover { background: #2563eb; }
  .run-btn:active { transform: scale(0.98); }

  .error-banner {
    background: rgba(248,92,80,0.12);
    border: 1px solid rgba(248,92,80,0.3);
    border-radius: 6px;
    color: #f85c50;
    font-size: 11px;
    padding: 8px;
    word-break: break-all;
  }
  .editor-stats {
    font-size: 11px;
    opacity: 0.4;
    text-align: center;
  }

  /* ── Canvas ── */
  .canvas-wrap {
    flex: 1;
    position: relative;
    overflow: hidden;
    background: var(--bg);
    background-image:
      linear-gradient(var(--grid1) 1px, transparent 1px),
      linear-gradient(90deg, var(--grid1) 1px, transparent 1px),
      linear-gradient(var(--grid2) 1px, transparent 1px),
      linear-gradient(90deg, var(--grid2) 1px, transparent 1px);
    background-size: 100px 100px, 100px 100px, 20px 20px, 20px 20px;
  }

  .graph-svg {
    position: absolute;
    top: 0; left: 0;
    width: 10000px;
    height: 10000px;
    will-change: transform;
  }

  /* ── Loading ── */
  .loading-overlay {
    position: absolute;
    inset: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--overlay);
    backdrop-filter: blur(4px);
  }
  .spinner {
    width: 28px; height: 28px;
    border: 2.5px solid rgba(128,128,128,0.2);
    border-top-color: var(--spinner);
    border-radius: 50%;
    animation: spin 0.75s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Empty state ── */
  .empty-state {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    opacity: 0.3;
    pointer-events: none;
  }
  .empty-icon { font-size: 48px; }
  .empty-state p { font-size: 14px; }

  /* ── Edges ── */
  .edge-path {
    cursor: pointer;
    transition: stroke 0.15s;
  }
  .edge-label {
    font-family: inherit;
    font-size: 10px;
    pointer-events: none;
    opacity: 0.7;
  }

  /* ── Nodes ── */
  .node-g {
    cursor: pointer;
  }
  .node-rows {
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
    font-size: 12px;
    font-weight: 500;
    border-radius: 6px;
  }
  .node-row {
    display: flex;
    align-items: center;
    height: 30px;
    padding: 0 10px;
    border-bottom: 1px solid var(--div);
    gap: 4px;
    overflow: hidden;
    white-space: nowrap;
  }
  .node-row.last { border-bottom: none; }

  .collapse-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 15px;
    height: 15px;
    border: 1px solid var(--div);
    border-radius: 3px;
    font-size: 11px;
    color: var(--text);
    cursor: pointer;
    flex-shrink: 0;
    opacity: 0.6;
    transition: opacity 0.15s, background 0.15s;
    margin-right: 2px;
    user-select: none;
  }
  .collapse-btn:hover { opacity: 1; background: rgba(128,128,128,0.15); }

  .row-key {
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 45%;
  }
  .row-val {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .color-swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    border: 1px solid rgba(128,128,128,0.3);
    margin-right: 4px;
    vertical-align: middle;
  }

  /* ── Modal ── */
  .modal-overlay {
    position: fixed;
    inset: 0;
    z-index: 100;
    background: rgba(0,0,0,0.55);
    backdrop-filter: blur(3px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .modal {
    background: var(--modal);
    border: 1px solid var(--mborder);
    border-radius: 12px;
    width: min(600px, 100%);
    max-height: 80vh;
    overflow-y: auto;
    box-shadow: 0 24px 64px rgba(0,0,0,0.5);
    scrollbar-width: thin;
    scrollbar-color: var(--scroll) transparent;
  }
  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    border-bottom: 1px solid var(--mborder);
  }
  .modal-title { font-weight: 600; font-size: 13px; }
  .modal-section { padding: 12px 16px; border-bottom: 1px solid var(--mborder); }
  .modal-section:last-child { border-bottom: none; }
  .modal-row-hd {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    font-size: 11px;
    opacity: 0.5;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .modal-code {
    background: rgba(0,0,0,0.2);
    border-radius: 6px;
    padding: 10px 12px;
    font-family: inherit;
    font-size: 12px;
    line-height: 1.6;
    overflow-x: auto;
    margin: 0;
    white-space: pre-wrap;
    word-break: break-all;
  }
  .copy-btn {
    background: rgba(59,130,246,0.15);
    border: 1px solid rgba(59,130,246,0.3);
    border-radius: 4px;
    color: #3b82f6;
    cursor: pointer;
    font-size: 11px;
    font-family: inherit;
    padding: 2px 8px;
    transition: background 0.15s;
  }
  .copy-btn:hover { background: rgba(59,130,246,0.25); }

  .modal-types {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .type-pill {
    display: flex;
    align-items: center;
    gap: 5px;
    background: rgba(128,128,128,0.1);
    border-radius: 4px;
    padding: 3px 8px;
    font-size: 11px;
  }
  .type-badge {
    background: rgba(59,130,246,0.15);
    border-radius: 3px;
    color: #3b82f6;
    font-size: 10px;
    padding: 1px 5px;
  }
</style>