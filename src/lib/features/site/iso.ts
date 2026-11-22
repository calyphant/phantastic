/**
 * Isometric projection for the home page's line figures. A point in a 3D grid (x right, y back,
 * z up) maps to the page with the classic 30 degree axes, so boxes drawn from it read as solids
 * without any image files.
 */
const COS = Math.cos(Math.PI / 6);
const SIN = Math.sin(Math.PI / 6);

function iso(x: number, y: number, z: number): [number, number] {
  return [(x - y) * COS, (x + y) * SIN - z];
}

const path = (points: readonly [number, number, number][]): string =>
  points
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${iso(...p)
          .map((v) => v.toFixed(1))
          .join(" ")}`
    )
    .join(" ") + " Z";

/** The three visible faces of a box (top, left, right) as SVG path data, back faces omitted. */
export function box(x: number, y: number, z: number, w: number, d: number, h: number) {
  return {
    top: path([
      [x, y, z + h],
      [x + w, y, z + h],
      [x + w, y + d, z + h],
      [x, y + d, z + h],
    ]),
    left: path([
      [x, y + d, z],
      [x + w, y + d, z],
      [x + w, y + d, z + h],
      [x, y + d, z + h],
    ]),
    right: path([
      [x + w, y, z],
      [x + w, y + d, z],
      [x + w, y + d, z + h],
      [x + w, y, z + h],
    ]),
  };
}
