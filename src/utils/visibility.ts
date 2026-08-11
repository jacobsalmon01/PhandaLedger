/**
 * 2D visibility for the battlemap lighting: computes the region a light can
 * actually reach given the painted wall cells, so light stops at walls instead
 * of passing through them.
 *
 * Pure geometry — no store or DOM access — so it can be unit tested.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface GridGeom {
  cellSize: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Build occluding segments from wall cells: only edges *exposed* to non-wall
 * space (shared edges between two wall cells occlude nothing extra), and only
 * for cells near enough to the origin to matter.
 */
export function wallSegments(
  wallCells: string[],
  grid: GridGeom,
  origin: Point,
  maxDist: number,
): Segment[] {
  const walls = new Set(wallCells);
  const segs: Segment[] = [];
  const reach = maxDist + grid.cellSize * 1.5;

  for (const key of walls) {
    const sep = key.indexOf(',');
    const col = parseInt(key.substring(0, sep), 10);
    const row = parseInt(key.substring(sep + 1), 10);
    const x = grid.offsetX + col * grid.cellSize;
    const y = grid.offsetY + row * grid.cellSize;
    const cx = x + grid.cellSize / 2;
    const cy = y + grid.cellSize / 2;
    if (Math.hypot(cx - origin.x, cy - origin.y) > reach) continue;

    const s = grid.cellSize;
    if (!walls.has(`${col},${row - 1}`)) segs.push({ x1: x, y1: y, x2: x + s, y2: y });         // top
    if (!walls.has(`${col},${row + 1}`)) segs.push({ x1: x, y1: y + s, x2: x + s, y2: y + s }); // bottom
    if (!walls.has(`${col - 1},${row}`)) segs.push({ x1: x, y1: y, x2: x, y2: y + s });         // left
    if (!walls.has(`${col + 1},${row}`)) segs.push({ x1: x + s, y1: y, x2: x + s, y2: y + s }); // right
  }
  return segs;
}

/** Is the origin inside one of the wall cells? (Light placed on a wall.) */
export function originInWall(wallCells: string[], grid: GridGeom, origin: Point): boolean {
  const col = Math.floor((origin.x - grid.offsetX) / grid.cellSize);
  const row = Math.floor((origin.y - grid.offsetY) / grid.cellSize);
  return wallCells.includes(`${col},${row}`);
}

/** Distance along a ray (origin + t·dir) to a segment, or Infinity if no hit. */
function rayHit(origin: Point, dirX: number, dirY: number, s: Segment): number {
  const ex = s.x2 - s.x1;
  const ey = s.y2 - s.y1;
  const denom = dirX * ey - dirY * ex;
  if (Math.abs(denom) < 1e-12) return Infinity; // parallel
  const dx = s.x1 - origin.x;
  const dy = s.y1 - origin.y;
  const t = (dx * ey - dy * ex) / denom;       // along ray
  const u = (dx * dirY - dy * dirX) / denom;   // along segment
  if (t < 1e-9 || u < -1e-9 || u > 1 + 1e-9) return Infinity;
  return t;
}

/**
 * Visibility polygon around `origin`, bounded by `maxDist` where nothing
 * occludes. Rays are cast at each segment endpoint (± a hair, to slide past
 * corners), points sorted by angle. Returns null when there is nothing to
 * occlude — callers can skip clipping entirely.
 */
export function visibilityPolygon(
  origin: Point,
  maxDist: number,
  segments: Segment[],
): Point[] | null {
  if (segments.length === 0) return null;

  const EPS = 0.0001;
  const bound = maxDist * 1.05;
  const angles: number[] = [];
  for (const s of segments) {
    for (const [px, py] of [[s.x1, s.y1], [s.x2, s.y2]] as const) {
      const a = Math.atan2(py - origin.y, px - origin.x);
      angles.push(a - EPS, a, a + EPS);
    }
  }
  // Boundary spokes so unobstructed directions are part of the polygon too —
  // without these the polygon would only cover directions that face a wall.
  const SPOKES = 24;
  for (let i = 0; i < SPOKES; i++) {
    angles.push(-Math.PI + (i * 2 * Math.PI) / SPOKES);
  }

  const points: Array<Point & { angle: number }> = [];
  for (const a of angles) {
    const dirX = Math.cos(a);
    const dirY = Math.sin(a);
    let nearest = bound;
    for (const s of segments) {
      const t = rayHit(origin, dirX, dirY, s);
      if (t < nearest) nearest = t;
    }
    points.push({ x: origin.x + dirX * nearest, y: origin.y + dirY * nearest, angle: a });
  }

  points.sort((p, q) => p.angle - q.angle);
  return points;
}

/** Point-in-polygon (ray crossing). Exposed for tests. */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}
