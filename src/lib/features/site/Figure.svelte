<script lang="ts">
  import { box } from "./iso.ts";

  // Line art in the isometric grid: each figure is a few boxes, drawn back to front so nearer
  // faces cover farther ones. Purely decorative; the caption beside it says what it means.
  let { kind }: { kind: "preview" | "reverse" | "private" } = $props();

  type Solid = {
    x: number;
    y: number;
    z: number;
    w: number;
    d: number;
    h: number;
    ghost?: boolean;
  };

  const SOLIDS: Record<typeof kind, Solid[]> = {
    // Stacked plates with a dashed one hovering above: the change, seen before it lands.
    preview: [
      { x: 0, y: 0, z: 0, w: 60, d: 60, h: 6 },
      { x: 0, y: 0, z: 12, w: 60, d: 60, h: 6 },
      { x: 0, y: 0, z: 24, w: 60, d: 60, h: 6 },
      { x: 0, y: 0, z: 52, w: 60, d: 60, h: 6, ghost: true },
    ],
    // Frames stepping back: a history you can walk through in either direction.
    reverse: Array.from({ length: 8 }, (_, i) => ({
      x: 56 - i * 8,
      y: 0,
      z: 0,
      w: 2,
      d: 44,
      h: 24 + i * 5,
    })),
    // A box inside a box: what is yours stays inside what you control.
    private: [
      { x: 0, y: 0, z: 0, w: 64, d: 64, h: 64, ghost: true },
      { x: 20, y: 20, z: 0, w: 24, d: 24, h: 24 },
    ],
  };

  const faces = $derived(
    SOLIDS[kind].map((solid) => ({
      ...solid,
      ...box(solid.x, solid.y, solid.z, solid.w, solid.d, solid.h),
    }))
  );
</script>

<svg
  viewBox="-70 -85 140 140"
  class="h-44 w-full text-muted-foreground"
  fill="none"
  stroke="currentColor"
  stroke-width="0.6"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each faces as face, index (index)}
    <g
      stroke-dasharray={face.ghost ? "2 2" : undefined}
      fill={face.ghost ? "none" : "var(--bg)"}
      opacity={face.ghost ? 0.8 : 1}
    >
      <path d={face.left} />
      <path d={face.right} />
      <path d={face.top} fill={face.ghost ? "none" : "var(--surface)"} />
    </g>
  {/each}
</svg>
