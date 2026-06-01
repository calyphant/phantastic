<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import TreeView from '$lib/components/ui/TreeView.svelte';

  // ─── Types ────────────────────────────────────────────────────────────────
  type NodeRow = {
    key: string | null;
    value: string | number | boolean | null;
    type: string;
    childrenCount?: number;
    to?: string[];
  };

  type GraphNode = {
    id: string;
    rows: NodeRow[];
    width: number;
    height: number;
    x: number;
    y: number;
    path: (string | number)[];
    parentKey?: string;
    parentType?: string;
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

  type Direction = 'RIGHT' | 'DOWN' | 'LEFT' | 'UP';
  type ViewMode = 'graph' | 'tree';
  type FileFormat = 'json' | 'yaml' | 'xml' | 'csv';

  // ─── Constants ───────────────────────────────────────────────────────────
  const ROW_H = 30;
  const PARENT_H = 36;
  const MAX_W = 700;
  const MIN_W = 45;

  // ─── Theme tokens (mirrors React codebase exactly) ────────────────────────
  const DARK = {
    bg: '#141414',
    grid1: '#1c1b1b',
    grid2: '#191919',
    nodeFill: '#292929',
    nodeStroke: '#424242',
    nodeStrokeHover: '#3b82f6',
    divider: '#383838',
    key: '#59b8ff',
    value: '#DCE5E7',
    int: '#e8c479',
    bool_t: '#00DC7D',
    bool_f: '#F85C50',
    null_c: '#939598',
    type_arr: '#FC9A40',
    type_obj: '#59b8ff',
    edge: '#444444',
    edgeHover: '#3b82f6',
    text: '#DCE5E7',
    overlay: 'rgba(0,0,0,0.1)',
    spinner_track: 'rgba(255,255,255,0.3)',
    spinner_head: '#FFFFFF',
    toolbar: '#262626',
    toolbarBorder: '#4D4D4D',
    input: '#1c1c1e',
    inputBorder: '#424242',
    modalBg: '#0f172a',
    modalBorder: '#334155',
    modalHeaderBorder: '#1f2937',
    modalCode: '#020617',
    modalCodeText: '#dbeafe',
    modalLabel: '#bfdbfe',
    copyBtn: '#111827',
    copyBtnHover: '#1f2937',
    copyBtnText: '#dbeafe',
    closeBtn: '#111827',
    closeBtnText: '#cbd5e1',
    scrollbar: '#334155',
    interactive: '#b9bbbe',
    interactiveHover: '#dcddde',
    backgroundSecondary: '#2f3136',
    textPositive: 'hsl(139,51.6%,52.2%)',
    overlayBg: 'rgba(0,0,0,0.2)',
    toolbarGlass: 'rgba(28,28,30,0.72)',
    toolbarGlassBorder: 'rgba(255,255,255,0.08)',
  };

  const LIGHT = {
    bg: '#f7f7f7',
    grid1: '#ebe8e8',
    grid2: '#f2eeee',
    nodeFill: '#ffffff',
    nodeStroke: '#BCBEC0',
    nodeStrokeHover: '#2563eb',
    divider: '#e6e6e6',
    key: '#761CEA',
    value: '#535353',
    int: '#FD0079',
    bool_t: '#748700',
    bool_f: '#FF0000',
    null_c: '#afafaf',
    type_arr: '#FF6B00',
    type_obj: '#761CEA',
    edge: '#BCBEC0',
    edgeHover: '#2563eb',
    text: '#2e3338',
    overlay: 'rgba(255,255,255,0.38)',
    spinner_track: 'rgba(17,24,39,0.2)',
    spinner_head: '#111827',
    toolbar: '#ECECEC',
    toolbarBorder: '#4D4D4D',
    input: '#f3f4f6',
    inputBorder: '#d1d5db',
    modalBg: '#0f172a',
    modalBorder: '#334155',
    modalHeaderBorder: '#1f2937',
    modalCode: '#020617',
    modalCodeText: '#dbeafe',
    modalLabel: '#bfdbfe',
    copyBtn: '#111827',
    copyBtnHover: '#1f2937',
    copyBtnText: '#dbeafe',
    closeBtn: '#111827',
    closeBtnText: '#cbd5e1',
    scrollbar: '#334155',
    interactive: '#4f5660',
    interactiveHover: '#2e3338',
    backgroundSecondary: '#f2f3f5',
    textPositive: '#008736',
    overlayBg: 'rgba(255,255,255,0.38)',
    toolbarGlass: 'rgba(255,255,255,0.72)',
    toolbarGlassBorder: 'rgba(0,0,0,0.06)',
  };

  // ─── State ────────────────────────────────────────────────────────────────
  let darkMode = $state(true);
  let T = $derived(darkMode ? DARK : LIGHT);

  let jsonInput = $state(`{
  "project": "JSON Crack",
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
  let isValid = $state(true);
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

  // Layout
  let direction = $state<Direction>('RIGHT');
  let viewMode = $state<ViewMode>('graph');
  let fileFormat = $state<FileFormat>('json');
  let liveTransform = $state(true);
  let fullscreen = $state(false);

  // Collapse
  let collapsed = new SvelteSet<string>();

  // Modal
  let selectedNode = $state<GraphNode | null>(null);
  let modalOpen = $state(false);
  let copiedField = $state<'content' | 'path' | null>(null);

  // Search
  let searchQuery = $state('');
  let searchOpen = $state(false);
  let searchIdx = $state(0);

  // Containers
  let svgEl = $state<SVGSVGElement | null>(null);
  let containerEl = $state<HTMLDivElement | null>(null);

  // Hover
  let hoveredEdge = $state<string | null>(null);
  let hoveredNode = $state<string | null>(null);

  // ELK
  let elk: unknown = null;

  // Rulers / gestures
  let rulersEnabled = $state(true);
  let gesturesEnabled = $state(false);

  // Parsed JSON object for tree view
  let parsedJson = $state<unknown>(null);

  // ─── Derived ──────────────────────────────────────────────────────────────
  let visibleNodes = $derived.by(() => {
    if (collapsed.size === 0) return nodes;
    const hidden = new SvelteSet<string>();
    for (const n of nodes) {
      for (const key of collapsed) {
        const prefix = JSON.parse(key) as (string | number)[];
        if (isPathHidden(prefix, n.path)) { hidden.add(n.id); break; }
      }
    }
    return nodes.filter(n => !hidden.has(n.id));
  });

  let visibleEdges = $derived.by(() => {
    const visIds = new SvelteSet(visibleNodes.map(n => n.id));
    return edges.filter(e => visIds.has(e.from) && visIds.has(e.to));
  });

  let searchMatches = $derived.by(() => {
    if (!searchQuery.trim()) return [] as string[];
    const q = searchQuery.toLowerCase();
    const matches: string[] = [];
    for (const n of visibleNodes) {
      for (const row of n.rows) {
        const k = row.key?.toLowerCase() ?? '';
        const v = String(row.value ?? '').toLowerCase();
        if (k.includes(q) || v.includes(q)) { matches.push(n.id); break; }
      }
    }
    return matches;
  });

  let searchMatchSet = $derived(new Set(searchMatches));

  let collapsedCount = $derived(collapsed.size);

  // ─── Helpers ──────────────────────────────────────────────────────────────
  function isPathHidden(prefix: (string | number)[], path: (string | number)[]): boolean {
    if (prefix.length === 0 || prefix.length > path.length) return false;
    for (let i = 0; i < prefix.length; i++) {
      if (prefix[i] !== path[i]) return false;
    }
    return true;
  }

  function pathKey(path: (string | number)[]): string {
    return JSON.stringify(path);
  }

  // DOM-based text measurement with cache (mirrors calculateNodeSize.ts)
  const sizeCache = new SvelteMap<string, { width: number; height: number }>();

  function measureNodeSize(text: string | [string, string][], single = false): { width: number; height: number } {
    const cacheKey = `${JSON.stringify(text)}-${single}`;
    const cached = sizeCache.get(cacheKey);
    if (cached) return cached;

    const str = Array.isArray(text)
      ? text.map(([k, v]) => `${k}: ${v}`).join('\n')
      : String(text);

    if (typeof document === 'undefined') {
      const lines = str.split('\n');
      const longestLine = lines.reduce((m, l) => Math.max(m, l.length), 0);
      const size = {
        width: Math.min(MAX_W, Math.max(MIN_W, longestLine * 8 + 24)),
        height: single ? PARENT_H : lines.length * ROW_H,
      };
      sizeCache.set(cacheKey, size);
      return size;
    }

    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;white-space:' +
      (single ? 'nowrap' : 'pre-wrap') +
      ';font-size:12px;font-weight:500;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;padding:0 10px;width:fit-content;';
    el.innerText = str;
    document.body.appendChild(el);
    const rect = el.getBoundingClientRect();
    document.body.removeChild(el);

    const lines = str.split('\n').length;
    const size = {
      width: Math.min(MAX_W, Math.max(MIN_W, rect.width + 4)),
      height: single ? PARENT_H : lines * ROW_H,
    };
    sizeCache.set(cacheKey, size);
    return size;
  }

  function getValueColor(type: string, value: unknown): string {
    if (value === null) return T.null_c;
    if (type === 'object') return T.type_obj;
    if (type === 'array') return T.type_arr;
    if (type === 'number') return T.int;
    if (value === true) return T.bool_t;
    if (value === false) return T.bool_f;
    return T.value;
  }

  function rowDisplayText(row: NodeRow): string {
    if (row.type === 'object') return `{${row.childrenCount ?? 0} keys}`;
    if (row.type === 'array') return `[${row.childrenCount ?? 0} items]`;
    if (row.value === null) return 'null';
    return String(row.value);
  }

  const URL_RE = /^(https?:\/\/)/i;
  const HEX_RE = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;
  const RGB_RE = /^rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)$/;
  const RGBA_RE = /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*(0|1|0\.\d+)\s*\)$/;

  function isUrl(v: string) { return URL_RE.test(v); }
  function isColor(v: string) { return HEX_RE.test(v) || RGB_RE.test(v) || RGBA_RE.test(v); }

  // ─── Parser (mirrors parser.ts using jsonc-parser) ────────────────────────
  async function parseJsonGraph(json: string): Promise<{ nodes: GraphNode[]; edges: GraphEdge[]; errors: unknown[] }> {
    const { parseTree, getNodePath } = await import('jsonc-parser');
    const parseErrors: unknown[] = [];
    const jsonTree = parseTree(json, parseErrors as never[]);

    if (!jsonTree) return { nodes: [], edges: [], errors: parseErrors };

    const outNodes: GraphNode[] = [];
    const outEdges: GraphEdge[] = [];
    let nid = 1;
    let eid = 1;

    function traverse(node: ReturnType<typeof parseTree>, parentId?: string): string | undefined {
      const id = String(nid++);
      const text: NodeRow[] = [];

      if (parentId !== undefined && node!.parent?.type === 'array') {
        outEdges.push({ id: String(eid++), from: parentId, to: id, label: '' });
      }

      const isArr = node!.type === 'array';
      const isRootArr = !node!.parent || node!.parent.type === 'array';

      if (isArr && isRootArr) {
        const count = node!.children?.length ?? 0;
        const displayText = `[${count} items]`;
        const { width, height } = measureNodeSize(displayText, true);
        outNodes.push({
          id,
          rows: [{ key: null, value: displayText, type: 'array', childrenCount: count }],
          width, height, x: 0, y: 0,
          path: getNodePath(node!) ?? [],
        });
        node!.children?.forEach(child => traverse(child, id));
        return id;
      }

      node!.children?.forEach(child => {
        if (!child.children || !child.children[1]) {
          traverse(child, id);
          return;
        }
        const key = child.children[0].value?.toString() ?? null;
        const valNode = child.children[1];
        const type = valNode.type;

        if (type === 'array') {
          const targetIds: string[] = [];
          valNode.children?.forEach(arrChild => {
            const cid = traverse(arrChild, undefined);
            if (cid) targetIds.push(cid);
          });
          text.push({ key, value: valNode.value as NodeRow['value'], type, to: targetIds, childrenCount: valNode.children?.length });
          targetIds.forEach(tid => outEdges.push({ id: String(eid++), from: id, to: tid, label: key }));
        } else if (type === 'object') {
          const objId = traverse(valNode, id);
          text.push({ key, value: valNode.value as NodeRow['value'], type, childrenCount: Object.keys(valNode.children ?? {}).length, to: objId ? [objId] : undefined });
          if (objId) outEdges.push({ id: String(eid++), from: id, to: objId, label: key });
        } else {
          text.push({ key, value: valNode.value as NodeRow['value'], type });
        }
      });

      const getParentInfo = () => {
        const path = getNodePath(node!);
        const pk = path?.pop()?.toString();
        if (!node!.parent) return { parentKey: pk, parentType: node!.type };
        if (node!.parent.type === 'array') {
          const pp = getNodePath(node!.parent);
          return { parentKey: pp?.pop()?.toString(), parentType: 'array' };
        }
        if (node!.parent.type === 'property') return { parentKey: pk, parentType: 'object' };
        return { parentKey: pk, parentType: node!.parent.type.replace('property', 'object') };
      };

      if (text.length === 0) {
        if (typeof node!.value === 'undefined') return undefined;
        const { width, height } = measureNodeSize(String(node!.value), true);
        outNodes.push({
          id,
          rows: [{ key: null, value: node!.value as NodeRow['value'], type: node!.type }],
          width, height, x: 0, y: 0,
          path: getNodePath(node!) ?? [],
          ...getParentInfo(),
        });
      } else {
        let displayText: string | [string, string][];
        if (text.some(r => r.key !== null)) {
          displayText = text.map(r => {
            const k = r.key === null ? '' : r.key;
            if (r.type === 'object') return [k, `{${r.childrenCount ?? 0} keys}`] as [string, string];
            if (r.type === 'array') return [k, `[${r.childrenCount ?? 0} items]`] as [string, string];
            if (r.value === null) return [k, 'null'] as [string, string];
            return [k, String(r.value)] as [string, string];
          });
        } else {
          displayText = String(text[0].value);
        }
        const { width, height } = measureNodeSize(displayText);
        outNodes.push({
          id,
          rows: text,
          width, height, x: 0, y: 0,
          path: getNodePath(node!) ?? [],
          ...getParentInfo(),
        });
      }
      return id;
    }

    traverse(jsonTree);
    return { nodes: outNodes, edges: outEdges, errors: parseErrors };
  }

  // ─── ELK Layout ───────────────────────────────────────────────────────────
  async function runElkLayout(ns: GraphNode[], es: GraphEdge[], dir: Direction) {
    if (!elk || ns.length === 0) return;
    const graph: ElkNode = {
      id: 'root',
      width: 0, height: 0,
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.direction': dir,
        'elk.layered.spacing.nodeNodeBetweenLayers': '60',
        'elk.spacing.nodeNode': '24',
        'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
        'elk.layered.compaction.postCompaction.strategy': 'EDGE_LENGTH',
        'elk.layered.edgeLabels.sideSelection': 'SMART_DOWN',
        'elk.edgeLabels.placement': 'TAIL',
        'elk.spacing.edgeLabel': '15',
      },
      children: ns.map(n => ({ id: n.id, width: n.width, height: n.height })),
      edges: es.map(e => ({
        id: e.id,
        sources: [e.from],
        targets: [e.to],
        labels: e.label ? [{ text: e.label, width: e.label.length * 6.5 + 8, height: 14 }] : [],
      })),
    };

    const result = await (elk as { layout: (g: ElkNode) => Promise<ElkNode> }).layout(graph);
    const posMap = new SvelteMap<string, { x: number; y: number }>();
    for (const child of result.children ?? []) posMap.set(child.id, { x: child.x ?? 0, y: child.y ?? 0 });

    nodes = ns.map(n => { const pos = posMap.get(n.id); return pos ? { ...n, ...pos } : n; });
    elkEdges = result.edges ?? [];
  }

  // ─── Edge SVG path ────────────────────────────────────────────────────────
  function edgePath(edge: ElkEdge): string {
    const sec = edge.sections?.[0];
    if (!sec) return '';
    const pts = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
    if (pts.length < 2) return '';
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const mx = (prev.x + curr.x) / 2;
      const my = (prev.y + curr.y) / 2;
      d += ` Q ${prev.x} ${prev.y} ${mx} ${my}`;
    }
    d += ` L ${pts[pts.length - 1].x} ${pts[pts.length - 1].y}`;
    return d;
  }

  // ─── Layout trigger ───────────────────────────────────────────────────────
  let layoutTimer: ReturnType<typeof setTimeout>;

  async function runLayout() {
    if (!elk) return;
    loading = true;
    await tick();
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(async () => {
      await runElkLayout(visibleNodes, visibleEdges, direction);
      loading = false;
      await tick();
      fitView();
    }, 60);
  }

  // ─── Camera ───────────────────────────────────────────────────────────────
  function fitView() {
    if (!containerEl || visibleNodes.length === 0) return;
    const cw = containerEl.clientWidth;
    const ch = containerEl.clientHeight;
    const xs = visibleNodes.map(n => n.x);
    const ys = visibleNodes.map(n => n.y);
    const x2s = visibleNodes.map(n => n.x + n.width);
    const y2s = visibleNodes.map(n => n.y + n.height);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const maxX = Math.max(...x2s), maxY = Math.max(...y2s);
    const gw = maxX - minX, gh = maxY - minY;
    if (gw === 0 || gh === 0) return;
    const pad = 60;
    const s = Math.min((cw - pad * 2) / gw, (ch - pad * 2) / gh, 1.4);
    scale = s;
    tx = (cw - gw * s) / 2 - minX * s;
    ty = (ch - gh * s) / 2 - minY * s;
  }

  function focusFirstNode() {
    if (nodes.length === 0) return;
    const first = nodes.find(n => !edges.some(e => e.to === n.id)) ?? nodes[0];
    if (!containerEl) return;
    const cw = containerEl.clientWidth;
    const ch = containerEl.clientHeight;
    const nx = first.x + first.width / 2;
    const ny = first.y + first.height / 2;
    tx = cw / 2 - nx * scale;
    ty = ch / 2 - ny * scale;
  }

  function zoomAt(cx: number, cy: number, dir: 1 | -1) {
    const factor = dir > 0 ? 1.12 : 0.89;
    const ns = Math.min(4, Math.max(0.08, scale * factor));
    tx = cx - (cx - tx) * (ns / scale);
    ty = cy - (cy - ty) * (ns / scale);
    scale = ns;
  }

  function zoomIn() { if (containerEl) zoomAt(containerEl.clientWidth / 2, containerEl.clientHeight / 2, 1); }
  function zoomOut() { if (containerEl) zoomAt(containerEl.clientWidth / 2, containerEl.clientHeight / 2, -1); }

  function onWheel(e: WheelEvent) {
    // Only intercept scroll events when zoom-on-scroll is enabled OR when the
    // browser signals a pinch-to-zoom gesture (ctrlKey is set by all major
    // browsers for trackpad pinch). Otherwise let the event bubble naturally
    // so the page can still scroll when gesturesEnabled is off.
    if (!gesturesEnabled && !e.ctrlKey) return;
    e.preventDefault();
    const rect = containerEl!.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1 : -1);
  }

  function onPointerDown(e: PointerEvent) {
    if ((e.target as Element).closest('.node-foreign,.collapse-btn,.modal-overlay')) return;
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
  function toggleCollapse(path: (string | number)[]) {
    const key = pathKey(path);
    if (collapsed.has(key)) collapsed.delete(key);
    else collapsed.add(key);
    collapsed = new SvelteSet(collapsed);
    // Show spinner immediately — before the 60ms debounce inside runLayout() fires.
    loading = true;
    void runLayout();
  }

  function isCollapsed(path: (string | number)[]): boolean {
    return collapsed.has(pathKey(path));
  }

  function collapseAll() {
    if (!parsedJson || typeof parsedJson !== 'object') return;
    const keys = Array.isArray(parsedJson) ? parsedJson.map((_, i) => i) : Object.keys(parsedJson as object);
    const next = new SvelteSet<string>();
    for (const k of keys) {
      const v = (parsedJson as Record<string | number, unknown>)[k as string & number];
      if (v && typeof v === 'object') next.add(pathKey([k]));
    }
    collapsed = next;
  }

  function expandAll() {
    collapsed = new SvelteSet();
  }

  // ─── Rebuild ──────────────────────────────────────────────────────────────
  async function rebuild() {
    parseError = '';
    isValid = true;
    try {
      const g = await parseJsonGraph(jsonInput);
      if (g.errors.length > 0) {
        isValid = false;
        parseError = 'JSON contains syntax errors';
      }
      parsedJson = JSON.parse(jsonInput);
      nodes = g.nodes;
      edges = g.edges;
      collapsed = new SvelteSet();
      await runLayout();
    } catch (e: unknown) {
      isValid = false;
      parseError = e instanceof Error ? e.message : String(e);
      loading = false;
    }
  }

  // ─── Effects ──────────────────────────────────────────────────────────────
  $effect(() => {
    void visibleNodes.length;
    void visibleEdges.length;
    if (elk && nodes.length > 0) runLayout();
  });

  $effect(() => {
    void direction;
    if (elk && nodes.length > 0) runLayout();
  });

  $effect(() => {
    if (liveTransform) {
      try {
        JSON.parse(jsonInput);
        isValid = true;
        parseError = '';
      } catch (e: unknown) {
        isValid = false;
        parseError = e instanceof Error ? e.message : String(e);
      }
    }
  });

  // ─── Mount ────────────────────────────────────────────────────────────────
  onMount(() => {
    // ResizeObserver is created synchronously so its cleanup can be returned
    // directly. onMount's type only allows a sync cleanup or Promise<never> —
    // an async callback that returns a cleanup function doesn't satisfy it.
    const ro = new ResizeObserver(() => {
      if (nodes.length > 0 && !loading) fitView();
    });
    if (containerEl) ro.observe(containerEl);

    // ELK and the initial rebuild are async; fire them as a void IIFE so the
    // outer onMount callback stays synchronous.
    void (async () => {
      const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
      elk = new ELK();
      await rebuild();
    })();

    return () => {
      ro.disconnect();
    };
  });

  // ─── Node modal ───────────────────────────────────────────────────────────
  function openNode(node: GraphNode) {
    selectedNode = node;
    modalOpen = true;
    copiedField = null;
  }

  function normalizeNodeData(rows: NodeRow[]): string {
    if (!rows || rows.length === 0) return '{}';
    if (rows.length === 1 && rows[0].key === null) return String(rows[0].value);
    const obj: Record<string, unknown> = {};
    rows.forEach(r => { if (r.type !== 'array' && r.type !== 'object' && r.key) obj[r.key] = r.value; });
    return JSON.stringify(obj, null, 2);
  }

  function jsonPathStr(path: (string | number)[]): string {
    if (!path || path.length === 0) return '$';
    return '$[' + path.map(s => typeof s === 'number' ? s : `"${s}"`).join('][') + ']';
  }

  async function copyToClipboard(text: string, field: 'content' | 'path') {
    try {
      await navigator.clipboard.writeText(text);
      copiedField = field;
      setTimeout(() => { if (copiedField === field) copiedField = null; }, 1200);
    } catch { copiedField = null; }
  }

  // ─── Search navigation ────────────────────────────────────────────────────
  function searchNext() {
    if (searchMatches.length === 0) return;
    searchIdx = (searchIdx + 1) % searchMatches.length;
    panToNode(searchMatches[searchIdx]);
  }

  function searchPrev() {
    if (searchMatches.length === 0) return;
    searchIdx = (searchIdx - 1 + searchMatches.length) % searchMatches.length;
    panToNode(searchMatches[searchIdx]);
  }

  function panToNode(id: string) {
    const node = visibleNodes.find(n => n.id === id);
    if (!node || !containerEl) return;
    const cw = containerEl.clientWidth;
    const ch = containerEl.clientHeight;
    tx = cw / 2 - (node.x + node.width / 2) * scale;
    ty = ch / 2 - (node.y + node.height / 2) * scale;
  }

  // ─── Keyboard shortcuts ───────────────────────────────────────────────────
  function onKeydown(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === '=') { e.preventDefault(); zoomIn(); }
    if (mod && e.key === '-') { e.preventDefault(); zoomOut(); }
    if (mod && e.key === 'f') { e.preventDefault(); searchOpen = !searchOpen; if (!searchOpen) searchQuery = ''; }
    if (mod && e.shiftKey && e.key === 'D') { e.preventDefault(); cycleDirection(); }
    if (e.shiftKey && e.key === '1') { e.preventDefault(); focusFirstNode(); }
    if (e.shiftKey && e.key === '2') { e.preventDefault(); fitView(); }
    if (e.key === 'Escape' && modalOpen) { modalOpen = false; }
    if (e.key === 'Escape' && searchOpen) { searchOpen = false; searchQuery = ''; }
  }

  function cycleDirection() {
    const dirs: Direction[] = ['RIGHT', 'DOWN', 'LEFT', 'UP'];
    direction = dirs[(dirs.indexOf(direction) + 1) % dirs.length];
  }

  // ─── Download (export) ────────────────────────────────────────────────────
  let downloadOpen = $state(false);
  let downloadBg = $state('#FFFFFF');
  let downloadFilename = $state('jsoncrack');
  let downloadFmt = $state<'png' | 'jpeg' | 'svg'>('png');

  async function exportImage() {
    const { toPng, toJpeg, toSvg } = await import('html-to-image');
    const el = containerEl?.querySelector('.graph-svg') as HTMLElement | null;
    if (!el) return;
    const opts = { backgroundColor: downloadBg, skipFonts: true };
    let uri: string;
    if (downloadFmt === 'png') uri = await toPng(el, opts);
    else if (downloadFmt === 'jpeg') uri = await toJpeg(el, opts);
    else uri = await toSvg(el, opts);
    const a = document.createElement('a');
    a.href = uri;
    a.download = `${downloadFilename}.${downloadFmt}`;
    a.click();
    downloadOpen = false;
  }
</script>

<svelte:window onkeydown={onKeydown} />

<!-- ─── Root ──────────────────────────────────────────────────────────────── -->
<div
  class="root"
  style="
    --bg:{T.bg};--grid1:{T.grid1};--grid2:{T.grid2};
    --toolbar:{T.toolbar};--tborder:{T.toolbarBorder};
    --text:{T.text};--input:{T.input};--iborder:{T.inputBorder};
    --spinner-track:{T.spinner_track};--spinner-head:{T.spinner_head};
    --overlay:{T.overlay};--edge:{T.edge};
    --modal:{T.modalBg};--mborder:{T.modalBorder};--mhborder:{T.modalHeaderBorder};
    --mcode:{T.modalCode};--mctext:{T.modalCodeText};--mlabel:{T.modalLabel};
    --copybtn:{T.copyBtn};--copybtn-hover:{T.copyBtnHover};--copybtn-text:{T.copyBtnText};
    --closebtn:{T.closeBtn};--closebtn-text:{T.closeBtnText};
    --scroll:{T.scrollbar};--interactive:{T.interactive};
    --bgsec:{T.backgroundSecondary};
    --glass:{T.toolbarGlass};--glass-border:{T.toolbarGlassBorder};
    --key:{T.key};--div:{T.divider};
    --nodeFill:{T.nodeFill};--nodeStroke:{T.nodeStroke};
    --textPos:{T.textPositive};
  "
>

  <!-- ── Toolbar ── -->
  <header class="toolbar">
    <div class="tb-left">
      <!-- Logo -->
      <div class="logo">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="22" height="22">
          <defs>
            <linearGradient id="lg" x1="1" y1="0.5" x2="0" y2="0.5">
              <stop offset="0" stop-color="#FFDE59"/>
              <stop offset="1" stop-color="#FF66C4"/>
            </linearGradient>
          </defs>
          <path fill="url(#lg)" d="M87.3 290.8h187a10.8 10.8 0 0 1 10.3 14.2l-62.8 188.6a20.8 20.8 0 0 1-19.8 14.2H15a10.8 10.8 0 0 1-10.3-14.2l62.8-188.6a20.8 20.8 0 0 1 19.8-14.2z"/>
          <path fill="url(#lg)" d="M363.1 290.8h187a10.8 10.8 0 0 1 10.3 14.2l-62.8 188.6a20.8 20.8 0 0 1-19.8 14.2H290.8a10.8 10.8 0 0 1-10.3-14.2l62.8-188.6a20.8 20.8 0 0 1 19.8-14.2z"/>
          <path fill="url(#lg)" d="M111.7 92.2h401a36.7 36.7 0 0 1 25.7 10.5l50.9 49.9a14.7 14.7 0 0 1 0 21l-50.9 49.9a36.7 36.7 0 0 1-25.7 10.5H111.7a6.1 6.1 0 0 1-4.3-10.5l50.9-49.9a14.7 14.7 0 0 0 0-21l-50.9-49.9a6.1 6.1 0 0 1 4.3-10.5z"/>
        </svg>
        <span>JSON CRACK</span>
      </div>

      <!-- File menu -->
      <div class="tb-menu-group">
        <div class="tb-menu">
          <button class="tb-menu-btn">File <span class="chevron">▾</span></button>
          <div class="tb-dropdown">
            <button class="tb-drop-item" onclick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([jsonInput],{type:'text/plain'})); a.download = `jsoncrack.${fileFormat}`; a.click(); }}>Export</button>
            <button class="tb-drop-item" onclick={() => document.getElementById('file-import')?.click()}>Import</button>
            <input id="file-import" type="file" accept=".json,.yaml,.yml,.xml,.csv" style="display:none" onchange={async (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; jsonInput = await f.text(); if (!liveTransform) rebuild(); }} />
          </div>
        </div>

        <div class="tb-menu">
          <button class="tb-menu-btn">View <span class="chevron">▾</span></button>
          <div class="tb-dropdown">
            <button class="tb-drop-item" class:active={viewMode==='graph'} onclick={() => viewMode = 'graph'}>Graph</button>
            <button class="tb-drop-item" class:active={viewMode==='tree'} onclick={() => viewMode = 'tree'}>Tree</button>
          </div>
        </div>

        <div class="tb-menu">
          <button class="tb-menu-btn">Tools <span class="chevron">▾</span></button>
          <div class="tb-dropdown">
            <button class="tb-drop-item" onclick={() => { try { jsonInput = JSON.stringify(JSON.parse(jsonInput), null, 2); } catch(e){ void e; } }}>Format JSON</button>
            <button class="tb-drop-item" onclick={() => { try { jsonInput = JSON.stringify(JSON.parse(jsonInput)); } catch(e){ void e; } }}>Minify JSON</button>
          </div>
        </div>
      </div>
    </div>

    <div class="tb-right">
      <!-- Theme toggle -->
      <button class="tb-icon-btn" onclick={() => darkMode = !darkMode} title="Toggle theme">
        {#if darkMode}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/></svg>
        {:else}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58a.996.996 0 0 0-1.41 0 .996.996 0 0 0 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37a.996.996 0 0 0-1.41 0 .996.996 0 0 0 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0a.996.996 0 0 0 0-1.41l-1.06-1.06zm1.06-12.37-1.06 1.06a.996.996 0 0 0 0 1.41c.39.39 1.03.39 1.41 0l1.06-1.06a.996.996 0 0 0 0-1.41.996.996 0 0 0-1.41 0zM7.05 18.36l-1.06 1.06a.996.996 0 0 0 0 1.41c.39.39 1.03.39 1.41 0l1.06-1.06a.996.996 0 0 0 0-1.41.996.996 0 0 0-1.41 0z"/></svg>
        {/if}
      </button>
      <!-- Fullscreen -->
      <button class="tb-icon-btn" onclick={() => { fullscreen = !fullscreen; }} title="Fullscreen">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
      </button>
    </div>
  </header>

  <!-- ── Body ── -->
  <div class="body" class:fullscreen>

    <!-- Editor panel -->
    {#if !fullscreen}
    <div class="editor-panel">
      <!-- Bottom bar (mirrors BottomBar.tsx) -->
      <div class="bottom-bar">
        <div class="bb-left">
          <button class="bb-btn" onclick={() => fullscreen = true} title="Close editor">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 3H3M3 21h18M3 3l18 18M21 21 3 3"/></svg>
          </button>

          <!-- Valid/invalid indicator -->
          <div class="bb-btn validity">
            {#if isValid}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={T.textPositive} stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
              <span style="font-size:11px">Valid</span>
            {:else}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
              <span style="font-size:11px;color:#ef4444">Invalid</span>
            {/if}
          </div>

          <!-- Live transform toggle -->
          <button
            class="bb-btn"
            class:active-live={liveTransform}
            onclick={() => liveTransform = !liveTransform}
            title="Live Transform"
          >
            {#if liveTransform}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/></svg>
            {:else}
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" opacity="0.4"><path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/></svg>
            {/if}
            <span style="font-size:11px">Live Transform</span>
          </button>

          {#if !liveTransform}
            <button class="bb-btn run" onclick={rebuild}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              Click to Transform
            </button>
          {/if}
        </div>

        <div class="bb-right">
          <!-- Format selector -->
          <div class="format-menu">
            <button class="bb-btn format-btn">
              {fileFormat.toUpperCase()} <span class="chevron">▾</span>
            </button>
            <div class="format-dropdown">
              {#each ['json','yaml','xml','csv'] as fmt (fmt)}
                <button class="format-item" class:active={fileFormat === fmt} onclick={() => fileFormat = fmt as FileFormat}>{fmt.toUpperCase()}</button>
              {/each}
            </div>
          </div>
        </div>
      </div>

      <!-- Text editor -->
      <div class="editor-wrap">
        <textarea
          class="editor"
          bind:value={jsonInput}
          spellcheck={false}
          oninput={() => { if (liveTransform) rebuild(); }}
        ></textarea>
      </div>

      {#if parseError && !isValid}
        <div class="error-banner">{parseError}</div>
      {/if}
    </div>
    {/if}

    <!-- Canvas / Tree -->
    <div class="canvas-outer">
      {#if viewMode === 'graph'}
        <!-- Graph canvas -->
        <div
          class="canvas-wrap"
          role="application"
          aria-label="JSON graph canvas"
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

          <!-- Graph SVG -->
          <svg
            bind:this={svgEl}
            class="graph-svg"
            style="transform: translate({tx}px,{ty}px) scale({scale}); transform-origin: 0 0;"
            role="img"
            aria-label="JSON data visualization"
          >
            <defs>
              <marker id="arr" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                <path d="M0,0 L0,6 L8,3 z" fill={T.edge}/>
              </marker>
              <marker id="arr-h" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
                <path d="M0,0 L0,6 L8,3 z" fill={T.edgeHover}/>
              </marker>
              <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="2" dy="2" stdDeviation="0" flood-color={darkMode ? 'rgba(0,0,0,0.6)' : 'rgba(15,23,42,0.25)'} flood-opacity="1"/>
              </filter>
            </defs>

            <!-- Edges -->
            <g>
              {#each elkEdges as ee (ee.id)}
                {@const path = edgePath(ee)}
                {@const hov = hoveredEdge === ee.id}
                {@const label = ee.labels?.[0]}
                {#if path}
                  <path
                    d={path}
                    fill="none"
                    stroke={hov ? T.edgeHover : T.edge}
                    stroke-width={hov ? 2 : 1.25}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    marker-end={hov ? 'url(#arr-h)' : 'url(#arr)'}
                    style="cursor:pointer;transition:stroke 120ms ease,stroke-width 120ms ease;"
                    role="presentation"
                    onmouseenter={() => hoveredEdge = ee.id}
                    onmouseleave={() => hoveredEdge = null}
                  />
                  {#if label?.text}
                    <text
                      x={label.x ?? 0}
                      y={(label.y ?? 0) + 10}
                      fill={hov ? T.edgeHover : T.null_c}
                      font-size="10"
                      font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
                      pointer-events="none"
                      opacity="0.7"
                    >{label.text}</text>
                  {/if}
                {/if}
              {/each}
            </g>

            <!-- Nodes -->
            <g>
              {#each visibleNodes as node (node.id)}
                {@const hov = hoveredNode === node.id}
                {@const isMatch = searchMatchSet.has(node.id)}
                {@const isSearchCurrent = searchMatches[searchIdx] === node.id}
                <g
                  transform="translate({node.x},{node.y})"
                  style="cursor:pointer"
                  role="button"
                  tabindex="0"
                  onclick={() => openNode(node)}
                  onkeydown={e => e.key === 'Enter' && openNode(node)}
                  onmouseenter={() => hoveredNode = node.id}
                  onmouseleave={() => hoveredNode = null}
                >
                  <rect
                    width={node.width}
                    height={node.height}
                    rx="5"
                    ry="5"
                    fill={T.nodeFill}
                    stroke={isSearchCurrent ? T.bool_t : isMatch ? T.textPositive : hov ? T.nodeStrokeHover : T.nodeStroke}
                    stroke-width={hov || isMatch ? 1.5 : 1}
                    filter={hov ? 'url(#shadow)' : ''}
                    style="transition:stroke 120ms ease;"
                  />

                  <foreignObject
                    class="node-foreign"
                    width={node.width}
                    height={node.height}
                    style="overflow:hidden;border-radius:5px;"
                  >
                    <div class="node-rows">
                      {#each node.rows as row, ri (ri)}
                        {@const isContainer = (row.type === 'object' || row.type === 'array') && (row.childrenCount ?? 0) > 0}
                        {@const rowPath = row.key != null ? [...node.path, row.key] : null}
                        {@const rowIsCollapsed = rowPath ? isCollapsed(rowPath) : false}
                        {@const vcolor = getValueColor(row.type, row.value)}
                        {@const isLast = ri === node.rows.length - 1}
                        <span
                          class="node-row"
                          class:last={isLast}
                          data-key="{row.key}: {row.value}"
                        >
                          {#if isContainer && rowPath}
                            <!-- svelte-ignore a11y_click_events_have_key_events -->
                            <span
                              class="collapse-btn"
                              data-collapse-path={JSON.stringify(rowPath)}
                              tabindex="0"
                              onclick={(e) => { e.stopPropagation(); toggleCollapse(rowPath!); }}
                              title={rowIsCollapsed ? 'Expand' : 'Collapse'}
                              role="button"
                              aria-label={rowIsCollapsed ? 'Expand' : 'Collapse'}
                              aria-expanded={!rowIsCollapsed}
                            >{rowIsCollapsed ? '+' : '−'}</span>
                          {/if}
                          {#if row.key !== null}
                            <span class="row-key" style="color:{T.key}">{row.key}: </span>
                          {/if}
                          <span class="row-val" style="color:{vcolor}">
                            {#if typeof row.value === 'string' && isUrl(row.value)}
                              <a
                                href={row.value}
                                target="_blank"
                                rel="noopener noreferrer"
                                style="color:{T.key};text-decoration:underline;pointer-events:all;"
                                onclick={(e) => e.stopPropagation()}
                              >{row.value}</a>
                            {:else if typeof row.value === 'string' && isColor(row.value)}
                              <span class="color-swatch" style="background:{row.value}"></span>{row.value}
                            {:else}
                              {rowDisplayText(row)}
                            {/if}
                          </span>
                        </span>
                      {/each}
                    </div>
                  </foreignObject>
                </g>
              {/each}
            </g>
          </svg>

          <!-- Empty state -->
          {#if !loading && visibleNodes.length === 0 && !parseError}
            <div class="empty-state">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" opacity="0.3"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M17.5 17.5h.01"/></svg>
              <p style="font-size:14px;opacity:0.3">No data to visualize</p>
            </div>
          {/if}

          <!-- Secure badge (bottom right, mirrors SecureInfo.tsx) -->
          <!-- Tooltip is rendered via the .secure-badge::after pseudo-element; no JS needed. -->
          <div class="secure-badge">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:#0ca678"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>
          </div>

          <!-- Floating bottom toolbar (mirrors GraphView/Toolbar/index.tsx) -->
          <div class="float-toolbar">
            <!-- Search bar -->
            {#if searchOpen}
              <div class="float-searchbar">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" opacity="0.6"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                <!-- svelte-ignore a11y_autofocus -->
                <input
                  class="float-search-input"
                  type="search"
                  placeholder="Search nodes"
                  bind:value={searchQuery}
                  autofocus
                  onkeydown={(e) => {
                    if (e.key === 'Enter' && e.shiftKey) searchPrev();
                    else if (e.key === 'Enter') searchNext();
                    else if (e.key === 'Escape') { searchOpen = false; searchQuery = ''; }
                  }}
                />
                {#if searchQuery}
                  <span class="search-counter" class:no-match={searchMatches.length === 0}>
                    {searchMatches.length === 0 ? 'No matches' : `${searchIdx + 1} / ${searchMatches.length}`}
                  </span>
                {/if}
                <button class="float-btn sm" onclick={searchPrev} disabled={searchMatches.length === 0} title="Previous (⇧↵)">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="18 15 12 9 6 15"/></svg>
                </button>
                <button class="float-btn sm" onclick={searchNext} disabled={searchMatches.length === 0} title="Next (↵)">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
                </button>
                <button class="float-btn sm" onclick={() => { searchOpen = false; searchQuery = ''; }} title="Close (Esc)">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            {/if}

            <!-- Main dock -->
            <div class="float-dock">
              <!-- Focus first -->
              <button class="float-btn" onclick={focusFirstNode} title="Center first item (⇧1)">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/></svg>
              </button>
              <!-- Fit -->
              <button class="float-btn" onclick={fitView} title="Fit to center (⇧2)">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>
              </button>
              <!-- Zoom out -->
              <button class="float-btn" onclick={zoomOut} title="Zoom out">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
              <!-- Zoom in -->
              <button class="float-btn" onclick={zoomIn} title="Zoom in">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>

              <div class="float-divider"></div>

              <!-- Export -->
              <button class="float-btn" onclick={() => downloadOpen = true} title="Export image">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              </button>
              <!-- Search -->
              <button class="float-btn" class:active={searchOpen} onclick={() => { searchOpen = !searchOpen; if (!searchOpen) searchQuery = ''; }} title="Search">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              </button>
              <!-- Rotate layout -->
              <button class="float-btn" onclick={cycleDirection} title="Rotate layout">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </button>
              <!-- Collapse/Expand all -->
              <button
                class="float-btn"
                onclick={() => collapsedCount > 0 ? expandAll() : collapseAll()}
                title={collapsedCount > 0 ? `Expand all (${collapsedCount} collapsed)` : 'Collapse all'}
              >
                {#if collapsedCount > 0}
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m7 1h3a2 2 0 0 0 2-2v-3"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                {:else}
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3m7 1h3a2 2 0 0 0 2-2v-3"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
                {/if}
              </button>

              <div class="float-divider"></div>

              <!-- Preferences -->
              <div class="pref-menu">
                <button class="float-btn" title="Preferences">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                </button>
                <div class="pref-dropdown">
                  <button class="pref-item" onclick={() => darkMode = !darkMode}>
                    {darkMode ? 'Light Mode' : 'Dark Mode'}
                  </button>
                  <button class="pref-item" onclick={() => gesturesEnabled = !gesturesEnabled}>
                    Zoom on Scroll
                    {#if gesturesEnabled}<span class="pref-check">✓</span>{/if}
                  </button>
                  <button class="pref-item" onclick={() => rulersEnabled = !rulersEnabled}>
                    Rulers
                    {#if rulersEnabled}<span class="pref-check">✓</span>{/if}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

      {:else}
        <!-- Tree view -->
        <div class="tree-wrap" style="background:{T.bg};color:{T.text};">
          {#if parsedJson !== null}
            <TreeView data={parsedJson} theme={T} />
          {/if}
        </div>
      {/if}
    </div>
  </div>
</div>

<!-- ── Node Modal (mirrors NodeModal exactly) ── -->
{#if modalOpen && selectedNode}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-overlay" onclick={() => modalOpen = false}>
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="modal" tabindex="-1" onclick={e => e.stopPropagation()} role="dialog" aria-modal="true">
      <div class="modal-header">
        <strong class="modal-title">Node Content</strong>
        <button class="modal-close" onclick={() => modalOpen = false} aria-label="Close modal">×</button>
      </div>

      <div class="modal-section">
        <div class="modal-row-hd">
          <span>Content</span>
          <button class="modal-copy-btn" onclick={() => copyToClipboard(normalizeNodeData(selectedNode!.rows), 'content')}>
            {copiedField === 'content' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre class="modal-code">{normalizeNodeData(selectedNode.rows)}</pre>
      </div>

      <div class="modal-section">
        <div class="modal-row-hd">
          <span>JSON Path</span>
          <button class="modal-copy-btn" onclick={() => copyToClipboard(jsonPathStr(selectedNode!.path), 'path')}>
            {copiedField === 'path' ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre class="modal-code">{jsonPathStr(selectedNode.path)}</pre>
      </div>
    </div>
  </div>
{/if}

<!-- ── Download Modal ── -->
{#if downloadOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="modal-overlay" onclick={() => downloadOpen = false}>
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="modal" onclick={e => e.stopPropagation()} style="max-width:400px;">
      <div class="modal-header">
        <strong class="modal-title">Download Image</strong>
        <button class="modal-close" onclick={() => downloadOpen = false}>×</button>
      </div>
      <div class="modal-section" style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <label for="dl-filename" style="font-size:11px;opacity:0.6;display:block;margin-bottom:4px;">File Name</label>
          <input id="dl-filename" class="dl-input" bind:value={downloadFilename} />
        </div>
        <div style="display:flex;gap:4px;">
          {#each ['png','jpeg','svg'] as fmt (fmt)}
            <button class="fmt-seg" class:active={downloadFmt === fmt} onclick={() => downloadFmt = fmt as 'png'|'jpeg'|'svg'}>{fmt.toUpperCase()}</button>
          {/each}
        </div>
        <div>
          <label for="dl-bg-input" style="font-size:11px;opacity:0.6;display:block;margin-bottom:4px;">Background Color</label>
          <!-- Preset swatches — clicking sets downloadBg immediately. -->
          <div class="swatch-grid">
            {#each ['#B80000','#DB3E00','#FCCB00','#008B02','#006B76','#1273DE','#004DCF','#5300EB','#EB9694','#FAD0C3','#FEF3BD','#C1E1C5','#BEDADC','#C4DEF6','#BED3F3','#D4C4FB','transparent'] as sw (sw)}
              <button
                class="swatch-btn"
                class:swatch-selected={downloadBg === sw}
                style="background:{sw === 'transparent' ? 'transparent' : sw};"
                onclick={() => downloadBg = sw}
                title={sw}
                aria-label={sw}
              >
                {#if sw === 'transparent'}
                  <!-- Checkerboard pattern rendered via CSS to indicate transparency. -->
                  <span class="swatch-transparent"></span>
                {/if}
              </button>
            {/each}
          </div>
          <!-- Allow the user to also type an arbitrary CSS color string. -->
          <input id="dl-bg-input" class="dl-input" bind:value={downloadBg} style="font-size:12px;" placeholder="e.g. #FFFFFF or transparent" />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button class="dl-btn" onclick={exportImage}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            Download
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  /* ── Root ── */
  .root {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100vh;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    font-size: 13px;
    overflow: hidden;
  }

  /* ── Toolbar ── */
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 45px;
    padding: 6px 12px;
    background: var(--toolbar);
    border-bottom: 1px solid var(--tborder);
    flex-shrink: 0;
    gap: 4px;
    z-index: 36;
  }

  .tb-left, .tb-right {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .logo {
    display: flex;
    align-items: center;
    gap: 6px;
    font-weight: 800;
    font-size: 14px;
    color: var(--text);
    white-space: nowrap;
    padding: 6px;
    margin-right: 4px;
  }

  /* Toolbar menu buttons */
  .tb-menu-group { display: flex; gap: 0; }

  .tb-menu {
    position: relative;
  }
  .tb-menu:hover .tb-dropdown { display: block; }

  .tb-menu-btn {
    display: flex;
    align-items: center;
    gap: 3px;
    background: none;
    border: none;
    color: var(--interactive);
    font-size: 14px;
    padding: 6px;
    border-radius: 3px;
    cursor: pointer;
    white-space: nowrap;
  }
  .tb-menu-btn:hover { background: rgba(0,0,0,0.08); color: var(--text); }

  .tb-dropdown {
    display: none;
    position: absolute;
    top: 100%;
    left: 0;
    background: var(--toolbar);
    border: 1px solid var(--tborder);
    border-radius: 6px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.3);
    min-width: 140px;
    z-index: 100;
    padding: 4px;
    margin-top: 2px;
  }

  .tb-drop-item {
    display: block;
    width: 100%;
    text-align: left;
    background: none;
    border: none;
    color: var(--text);
    font-size: 13px;
    padding: 7px 10px;
    border-radius: 4px;
    cursor: pointer;
    white-space: nowrap;
  }
  .tb-drop-item:hover { background: rgba(128,128,128,0.12); }
  .tb-drop-item.active { background: rgba(59,130,246,0.15); color: #3b82f6; }

  .chevron { font-size: 10px; opacity: 0.6; }

  .tb-icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    color: var(--interactive);
    padding: 6px;
    border-radius: 3px;
    cursor: pointer;
  }
  .tb-icon-btn:hover { background: rgba(0,0,0,0.08); color: var(--text); }

  /* ── Body ── */
  .body {
    display: flex;
    flex: 1;
    overflow: hidden;
  }
  .body.fullscreen .editor-panel { display: none; }

  /* ── Editor panel ── */
  .editor-panel {
    display: flex;
    flex-direction: column;
    width: 450px;
    min-width: 300px;
    max-width: 800px;
    flex-shrink: 0;
    border-right: 1px solid var(--tborder);
    background: var(--bgsec);
    position: relative;
  }

  /* ── Bottom bar ── */
  .bottom-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 6px;
    border-bottom: 1px solid var(--tborder);
    background: var(--toolbar);
    flex-shrink: 0;
    gap: 4px;
    flex-wrap: nowrap;
    overflow: hidden;
  }
  .bb-left, .bb-right { display: flex; align-items: center; gap: 0; }

  .bb-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 2px 8px;
    font-size: 12px;
    font-weight: 500;
    color: var(--interactive);
    background: transparent;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    white-space: nowrap;
    transition: background 120ms ease, color 120ms ease;
  }
  .bb-btn:hover { background: rgba(128,128,128,0.1); color: var(--text); }
  .bb-btn.validity { cursor: default; }
  .bb-btn.validity:hover { background: transparent; }
  .bb-btn.run { color: var(--text); }
  .bb-btn.run:hover { background: rgba(128,128,128,0.1); }
  .active-live { color: var(--text); }

  /* Format dropdown */
  .format-menu { position: relative; }
  .format-menu:hover .format-dropdown { display: block; }
  .format-btn { font-size: 12px; }
  .format-dropdown {
    display: none;
    position: absolute;
    bottom: 100%;
    right: 0;
    background: var(--toolbar);
    border: 1px solid var(--tborder);
    border-radius: 6px;
    box-shadow: 0 -4px 20px rgba(0,0,0,0.3);
    min-width: 80px;
    z-index: 100;
    padding: 4px;
    margin-bottom: 4px;
  }
  .format-item {
    display: block;
    width: 100%;
    text-align: left;
    background: none;
    border: none;
    color: var(--text);
    font-size: 12px;
    padding: 5px 10px;
    border-radius: 4px;
    cursor: pointer;
  }
  .format-item:hover { background: rgba(128,128,128,0.12); }
  .format-item.active { color: #3b82f6; }

  /* ── Editor textarea ── */
  .editor-wrap {
    flex: 1;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .editor {
    flex: 1;
    width: 100%;
    height: 100%;
    background: var(--bgsec);
    border: none;
    color: var(--text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
    font-size: 13px;
    line-height: 1.6;
    padding: 12px;
    resize: none;
    outline: none;
    min-height: 0;
  }

  .error-banner {
    background: rgba(248,92,80,0.12);
    border-top: 1px solid rgba(248,92,80,0.3);
    color: #f85c50;
    font-size: 11px;
    padding: 8px 12px;
    word-break: break-all;
    flex-shrink: 0;
  }

  /* ── Canvas outer ── */
  .canvas-outer {
    flex: 1;
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  /* ── Canvas wrap ── */
  .canvas-wrap {
    flex: 1;
    position: relative;
    overflow: hidden;
    background: var(--bg);
    background-image:
      linear-gradient(var(--grid1) 1.5px, transparent 1.5px),
      linear-gradient(90deg, var(--grid1) 1.5px, transparent 1.5px),
      linear-gradient(var(--grid2) 1px, transparent 1px),
      linear-gradient(90deg, var(--grid2) 1px, transparent 1px);
    background-position: -1.5px -1.5px, -1.5px -1.5px, -1px -1px, -1px -1px;
    background-size: 100px 100px, 100px 100px, 20px 20px, 20px 20px;
  }

  .graph-svg {
    position: absolute;
    top: 0; left: 0;
    width: 10000px;
    height: 10000px;
    will-change: transform;
  }

  /* ── Tree view ── */
  .tree-wrap {
    flex: 1;
    overflow: auto;
    padding: 12px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 14px;
    font-weight: 500;
  }

  /* ── Loading ── */
  .loading-overlay {
    position: absolute;
    inset: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--overlay);
    backdrop-filter: blur(6px) saturate(110%);
    pointer-events: all;
  }
  .spinner {
    width: 30px; height: 30px;
    border-radius: 9999px;
    border: 3px solid var(--spinner-track);
    border-top-color: var(--spinner-head);
    border-right-color: var(--spinner-head);
    animation: spin 0.9s linear infinite;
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
    pointer-events: none;
  }

  /* ── Secure badge ── */
  .secure-badge {
    position: absolute;
    bottom: 14px;
    right: 14px;
    z-index: 3;
    width: 32px;
    height: 32px;
    border-radius: 9999px;
    background: rgba(12,166,120,0.12);
    border: 1px solid rgba(20,184,166,0.15);
    box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: default;
    backdrop-filter: blur(12px);
    /* Required for the absolutely-positioned tooltip pseudo-element. */
    isolation: isolate;
  }

  /* CSS-only tooltip — no JS required. */
  .secure-badge::after {
    content: 'Your data is processed locally on your device.';
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    white-space: nowrap;
    background: #0f172a;
    color: #ffffff;
    font-size: 12px;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    font-weight: 400;
    padding: 4px 10px;
    border-radius: 6px;
    pointer-events: none;
    opacity: 0;
    transition: opacity 120ms ease;
    z-index: 10;
    box-shadow: 0 4px 12px rgba(0,0,0,0.35);
  }
  .secure-badge:hover::after { opacity: 1; }

  /* ── Floating bottom toolbar ── */
  .float-toolbar {
    position: absolute;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 3;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
  }
  .float-toolbar > * { pointer-events: all; }

  .float-searchbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 8px;
    min-width: 360px;
    background: var(--glass);
    border: 1px solid var(--glass-border);
    border-radius: 14px;
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: 0 8px 24px rgba(0,0,0,0.15);
  }

  .float-search-input {
    flex: 1;
    background: none;
    border: none;
    outline: none;
    color: var(--text);
    font-size: 12px;
    font-family: inherit;
    min-height: 26px;
    padding: 0 4px;
  }
  .float-search-input::placeholder { opacity: 0.4; }

  .search-counter {
    font-size: 11px;
    font-weight: 500;
    opacity: 0.55;
    white-space: nowrap;
    padding: 0 4px;
  }
  .search-counter.no-match { color: #f87171; opacity: 1; }

  .float-dock {
    display: flex;
    align-items: center;
    padding: 5px;
    gap: 0;
    background: var(--glass);
    border: 1px solid var(--glass-border);
    border-radius: 14px;
    backdrop-filter: blur(20px) saturate(180%);
    box-shadow: 0 8px 24px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.06);
  }

  .float-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--interactive);
    cursor: pointer;
    transition: background 120ms ease, color 120ms ease;
  }
  .float-btn:hover { background: rgba(128,128,128,0.12); color: var(--text); }
  .float-btn.active { background: rgba(59,130,246,0.15); color: #3b82f6; }
  .float-btn:disabled { opacity: 0.3; cursor: default; }
  .float-btn.sm { width: 28px; height: 28px; border-radius: 6px; }

  .float-divider {
    width: 1px;
    height: 18px;
    margin: 0 4px;
    background: var(--glass-border);
    align-self: center;
  }

  /* Preferences menu */
  .pref-menu { position: relative; }
  .pref-menu:hover .pref-dropdown { display: block; }

  .pref-dropdown {
    display: none;
    position: absolute;
    bottom: calc(100% + 6px);
    right: 0;
    background: var(--toolbar);
    border: 1px solid var(--tborder);
    border-radius: 8px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.3);
    min-width: 160px;
    z-index: 200;
    padding: 4px;
  }

  .pref-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    text-align: left;
    background: none;
    border: none;
    color: var(--text);
    font-size: 13px;
    padding: 7px 10px;
    border-radius: 4px;
    cursor: pointer;
  }
  .pref-item:hover { background: rgba(128,128,128,0.12); }
  .pref-check { color: #3b82f6; }

  /* ── Nodes ── */
  .node-rows {
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
    font-size: 12px;
    font-weight: 500;
  }

  .node-row {
    padding: 3px 10px;
    height: 30px;
    line-height: 24px;
    display: flex;
    align-items: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-bottom: 1px solid var(--div);
    box-sizing: border-box;
    gap: 4px;
  }
  .node-row.last { border-bottom: none; }

  .collapse-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    margin-right: 6px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    color: var(--interactive);
    background: transparent;
    border: 1px solid var(--div);
    border-radius: 3px;
    opacity: 0.6;
    pointer-events: all;
    cursor: pointer;
    user-select: none;
    vertical-align: middle;
    flex-shrink: 0;
    transition: opacity 120ms ease, background 120ms ease;
  }
  .collapse-btn:hover { opacity: 1; background: var(--div); }

  .row-key {
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .row-val {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .color-swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    border: 1px solid rgba(0,0,0,0.25);
    margin-right: 4px;
    vertical-align: middle;
    flex-shrink: 0;
  }

  /* ── Modal ── */
  .modal-overlay {
    position: fixed;
    inset: 0;
    z-index: 2147483646;
    background: rgba(1,6,15,0.66);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    backdrop-filter: blur(3px);
  }

  .modal {
    width: min(680px, calc(100vw - 32px));
    max-height: min(80vh, 760px);
    overflow: auto;
    border-radius: 12px;
    border: 1px solid var(--mborder);
    background: var(--modal);
    color: #e2e8f0;
    box-shadow: 0 24px 64px rgba(0,0,0,0.5);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    scrollbar-width: thin;
    scrollbar-color: var(--scroll) transparent;
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border-bottom: 1px solid var(--mhborder);
    font-size: 14px;
  }

  .modal-title { font-weight: 600; }

  .modal-close {
    border: 1px solid var(--mborder);
    border-radius: 6px;
    background: var(--closebtn);
    color: var(--closebtn-text);
    width: 30px;
    height: 30px;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .modal-close:hover { background: #1f2937; }

  .modal-section {
    padding: 12px 14px 14px;
  }

  .modal-row-hd {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
    color: var(--mlabel);
    font-size: 12px;
    font-weight: 600;
  }

  .modal-copy-btn {
    border: 1px solid var(--mborder);
    border-radius: 6px;
    background: var(--copybtn);
    color: var(--copybtn-text);
    height: 26px;
    padding: 0 10px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .modal-copy-btn:hover { background: var(--copybtn-hover); }

  .modal-code {
    margin: 0;
    padding: 10px 12px;
    border-radius: 8px;
    border: 1px solid var(--mborder);
    background: var(--mcode);
    color: var(--mctext);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 500 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
  }

  /* ── Download modal inputs ── */
  .dl-input {
    width: 100%;
    background: rgba(255,255,255,0.06);
    border: 1px solid var(--mborder);
    border-radius: 6px;
    color: #e2e8f0;
    font-size: 13px;
    padding: 7px 10px;
    outline: none;
    font-family: inherit;
    box-sizing: border-box;
  }
  .dl-input:focus { border-color: #3b82f6; }

  .fmt-seg {
    flex: 1;
    padding: 7px;
    background: rgba(255,255,255,0.06);
    border: 1px solid var(--mborder);
    border-radius: 6px;
    color: #94a3b8;
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
    transition: all 120ms ease;
  }
  .fmt-seg.active { background: rgba(20,184,166,0.18); color: #0ca678; border-color: rgba(20,184,166,0.3); }

  .dl-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 16px;
    background: #0ca678;
    border: none;
    border-radius: 8px;
    color: #fff;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    transition: background 120ms ease;
  }
  .dl-btn:hover { background: #099268; }

  /* ── Download modal swatch grid ── */
  .swatch-grid {
    display: grid;
    grid-template-columns: repeat(9, 1fr);
    gap: 6px;
    margin-bottom: 12px;
  }

  .swatch-btn {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    border: 2px solid transparent;
    cursor: pointer;
    padding: 0;
    position: relative;
    transition: border-color 100ms ease, transform 100ms ease;
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.12);
  }
  .swatch-btn:hover { transform: scale(1.15); }
  .swatch-btn.swatch-selected { border-color: #3b82f6; }

  /* Checkerboard overlay for the transparent swatch. */
  .swatch-transparent {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 2px;
    background-image:
      linear-gradient(45deg, #888 25%, transparent 25%),
      linear-gradient(-45deg, #888 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, #888 75%),
      linear-gradient(-45deg, transparent 75%, #888 75%);
    background-size: 6px 6px;
    background-position: 0 0, 0 3px, 3px -3px, -3px 0;
    opacity: 0.45;
  }
</style>