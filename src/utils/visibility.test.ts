import { describe, it, expect } from 'vitest';
import { wallSegments, visibilityPolygon, pointInPolygon, originInWall, polylineSegments, simplifyPolyline } from './visibility';

const GRID = { cellSize: 10, offsetX: 0, offsetY: 0 };

describe('wallSegments', () => {
  it('emits four edges for an isolated wall cell', () => {
    const segs = wallSegments(['3,3'], GRID, { x: 5, y: 5 }, 500);
    expect(segs).toHaveLength(4);
  });

  it('omits the shared edge between adjacent wall cells', () => {
    const segs = wallSegments(['3,3', '4,3'], GRID, { x: 5, y: 5 }, 500);
    // 8 edges total minus the 2 shared (one from each cell)
    expect(segs).toHaveLength(6);
  });

  it('skips cells far outside the light radius', () => {
    const segs = wallSegments(['50,50'], GRID, { x: 5, y: 5 }, 100);
    expect(segs).toHaveLength(0);
  });
});

describe('polylineSegments', () => {
  it('turns a polyline into consecutive segments', () => {
    const segs = polylineSegments(
      [{ points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }],
      { x: 5, y: 5 }, 100,
    );
    expect(segs).toHaveLength(2);
    expect(segs[0]).toEqual({ x1: 0, y1: 0, x2: 10, y2: 0 });
  });

  it('culls segments beyond the light radius', () => {
    const segs = polylineSegments(
      [{ points: [{ x: 500, y: 500 }, { x: 510, y: 500 }] }],
      { x: 0, y: 0 }, 100,
    );
    expect(segs).toHaveLength(0);
  });

  it('a diagonal wall blocks light behind it', () => {
    // Diagonal wall from (30,0) to (60,30); light at (10,10)
    const segs = polylineSegments(
      [{ points: [{ x: 30, y: 0 }, { x: 60, y: 30 }] }],
      { x: 10, y: 10 }, 300,
    );
    const poly = visibilityPolygon({ x: 10, y: 10 }, 300, segs)!;
    expect(pointInPolygon({ x: 60, y: 10 }, poly)).toBe(false); // behind the diagonal
    expect(pointInPolygon({ x: 20, y: 40 }, poly)).toBe(true);  // below it, clear line
  });
});

describe('simplifyPolyline', () => {
  it('collapses collinear points', () => {
    const pts = [{ x: 0, y: 0 }, { x: 5, y: 0.1 }, { x: 10, y: 0 }, { x: 15, y: -0.1 }, { x: 20, y: 0 }];
    expect(simplifyPolyline(pts, 1)).toEqual([{ x: 0, y: 0 }, { x: 20, y: 0 }]);
  });

  it('keeps significant corners', () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    const out = simplifyPolyline(pts, 1);
    expect(out).toHaveLength(3);
    expect(out[1]).toEqual({ x: 10, y: 0 });
  });

  it('approximates a curve within epsilon', () => {
    // Quarter circle radius 50, 30 samples
    const pts = Array.from({ length: 31 }, (_, i) => {
      const a = (i / 30) * (Math.PI / 2);
      return { x: Math.cos(a) * 50, y: Math.sin(a) * 50 };
    });
    const out = simplifyPolyline(pts, 2);
    expect(out.length).toBeGreaterThan(3);   // still curved
    expect(out.length).toBeLessThan(15);     // but much sparser
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[30]);
  });
});

describe('originInWall', () => {
  it('detects the origin sitting on a wall cell', () => {
    expect(originInWall(['2,2'], GRID, { x: 25, y: 25 })).toBe(true);
    expect(originInWall(['2,2'], GRID, { x: 45, y: 25 })).toBe(false);
  });
});

describe('visibilityPolygon', () => {
  it('returns null with nothing to occlude', () => {
    expect(visibilityPolygon({ x: 5, y: 5 }, 100, [])).toBeNull();
  });

  it('blocks points behind a wall but not beside it', () => {
    // Light at (5,15); vertical wall column of cells x∈[20,30] spanning y 0..40.
    const walls = ['2,0', '2,1', '2,2', '2,3'];
    const origin = { x: 5, y: 15 };
    const segs = wallSegments(walls, GRID, origin, 500);
    const poly = visibilityPolygon(origin, 500, segs)!;
    expect(poly).not.toBeNull();
    // Directly behind the wall: hidden
    expect(pointInPolygon({ x: 50, y: 15 }, poly)).toBe(false);
    // In front of the wall: visible
    expect(pointInPolygon({ x: 15, y: 15 }, poly)).toBe(true);
    // Past the wall's end (below y=40), light bends around: visible
    expect(pointInPolygon({ x: 15, y: 60 }, poly)).toBe(true);
  });

  it('light in a sealed room stays in the room', () => {
    // Room from (0,0) to (30,30) walled on all sides by cells ring at col/row 0..3
    const walls: string[] = [];
    for (let i = 0; i <= 4; i++) {
      walls.push(`${i},0`, `${i},4`, `0,${i}`, `4,${i}`);
    }
    const origin = { x: 25, y: 25 }; // inside the room (cells 1..3 are open)
    const segs = wallSegments(walls, GRID, origin, 500);
    const poly = visibilityPolygon(origin, 500, segs)!;
    // Inside the room: visible
    expect(pointInPolygon({ x: 15, y: 15 }, poly)).toBe(true);
    // Well outside the sealed room: hidden
    expect(pointInPolygon({ x: 80, y: 25 }, poly)).toBe(false);
    expect(pointInPolygon({ x: 25, y: 90 }, poly)).toBe(false);
  });

  it('unoccluded directions extend to the bound, not the wall', () => {
    const walls = ['5,0'];
    const origin = { x: 5, y: 55 };
    const segs = wallSegments(walls, GRID, origin, 200);
    const poly = visibilityPolygon(origin, 200, segs)!;
    // A point 150px away in the opposite direction of the wall is visible
    expect(pointInPolygon({ x: 5, y: 195 }, poly)).toBe(true);
  });
});
