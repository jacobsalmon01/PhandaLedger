import { describe, it, expect } from 'vitest';
import {
  validateScene3D,
  tokenCenterPx,
  cellCenterPx,
  pxToModel,
  ambientAt,
  pickFloor,
  eyeHeightFt,
  yawToward,
  isNotFloor,
} from './scene3d';

function starter() {
  return {
    app: 'PhandaLedger',
    kind: 'scene-3d',
    version: 1,
    originPx: [0, 0],
    feetPerPx: 0.5,
    model: {
      format: 'starter',
      regions: [{ polygon: [[0, 0], [50, 0], [50, 30], [0, 30]], holes: [], y: 0 }],
      walls: [{ points: [[0, 0], [50, 0]], closed: false, y: 0, height: 30 }],
    },
  };
}

describe('validateScene3D', () => {
  it('accepts a starter package', () => {
    const pkg = validateScene3D(starter());
    expect(pkg?.model.format).toBe('starter');
  });

  it('accepts a GLB package and keeps the not-floor list', () => {
    const pkg = validateScene3D({ ...starter(), model: { format: 'glb', data: 'data:model/gltf-binary;base64,AAAA', notFloor: ['vault', 7] } });
    expect(pkg?.model).toEqual({ format: 'glb', data: 'data:model/gltf-binary;base64,AAAA', notFloor: ['vault'] });
  });

  it('drops unknown fields so nothing extra reaches players', () => {
    const raw = { ...starter(), actors: [{ id: 'goblin', hidden: true }], notes: 'DM only' };
    raw.model.regions[0] = { ...raw.model.regions[0], name: "Slub's den" } as never;
    const pkg = validateScene3D(raw)!;
    expect(pkg).not.toHaveProperty('actors');
    expect(pkg).not.toHaveProperty('notes');
    expect(JSON.stringify(pkg)).not.toContain('Slub');
  });

  it('rejects other files and broken geometry', () => {
    expect(validateScene3D(null)).toBeNull();
    expect(validateScene3D({ ...starter(), kind: 'scene-library' })).toBeNull();
    expect(validateScene3D({ ...starter(), feetPerPx: 0 })).toBeNull();
    expect(validateScene3D({ ...starter(), model: { format: 'glb', data: 'https://example.com/x.glb' } })).toBeNull();
    const bad = starter();
    bad.model.regions[0].polygon = [[0, 0], [1, 1]];
    expect(validateScene3D(bad)).toBeNull();
  });
});

describe('coordinates', () => {
  const grid = { gridCellSize: 10, gridOffsetX: 3, gridOffsetY: 7 };

  it('centres a Huge token on its 3 × 3 footprint from the top-left anchor', () => {
    expect(tokenCenterPx(grid, { col: 2, row: 1, size: 3 })).toEqual({ x: 3 + 3.5 * 10, y: 7 + 2.5 * 10 });
    expect(tokenCenterPx(grid, { col: 2, row: 1, size: 1 })).toEqual(cellCenterPx(grid, 2, 1));
  });

  it('maps scene pixels to model feet', () => {
    expect(pxToModel({ originPx: [10, 20], feetPerPx: 0.5 }, { x: 30, y: 60 })).toEqual({ x: 10, z: 20 });
  });

  it('faces north at yaw 0 and east at −π/2', () => {
    expect(yawToward({ x: 0, z: 0 }, { x: 0, z: -10 })).toBeCloseTo(0);
    expect(yawToward({ x: 0, z: 0 }, { x: 10, z: 0 })).toBeCloseTo(-Math.PI / 2);
  });

  it('puts the eye below the top of the marker', () => {
    expect(eyeHeightFt(1)).toBeCloseTo(4.9);
    expect(eyeHeightFt(3)).toBeGreaterThan(eyeHeightFt(1));
  });
});

describe('ambientAt', () => {
  const meta = { lightingEnabled: true, ambientLightDefault: 'dark' as const, ambientLightCells: ['4,5:bright', '1,1:dim'] };

  it('uses painted cells over the default', () => {
    expect(ambientAt(meta, 4, 5)).toBe('bright');
    expect(ambientAt(meta, 1, 1)).toBe('dim');
    expect(ambientAt(meta, 2, 2)).toBe('dark');
  });

  it('treats lighting off as daylight everywhere', () => {
    expect(ambientAt({ ...meta, lightingEnabled: false }, 2, 2)).toBe('bright');
  });

  it('does not confuse 4,5 with 14,5', () => {
    expect(ambientAt({ ...meta, ambientLightCells: ['14,5:bright'] }, 4, 5)).toBe('dark');
  });
});

describe('pickFloor', () => {
  it('stands on the highest surface with no history (bridge deck over a stream)', () => {
    expect(pickFloor([30, 10])).toBe(30);
  });

  it('stays under the bridge when arriving from the lower route', () => {
    expect(pickFloor([30, 10], 10)).toBe(10);
  });

  it('takes the top when nothing is near the previous floor', () => {
    expect(pickFloor([80, 40], 0)).toBe(80);
  });

  it('returns null off the model', () => {
    expect(pickFloor([])).toBeNull();
  });
});

describe('isNotFloor', () => {
  const grudd = ['wall', 'cliff', 'shell', 'water', 'ladder', 'grate', 'roof', 'ceiling'];
  it('matches a term as a whole word anywhere in the name', () => {
    for (const n of ['roof', 'U_roof', 'L_roof_dam', 'U_wall_hide', 'U_roof_cliff_bark', 'L_Ceiling', 'roof.001']) {
      expect(isNotFloor(n, grudd)).toBe(true);
    }
  });
  it('keeps walkable parts', () => {
    for (const n of ['U_floor', 'L_deck', 'L_step', 'U_crown', 'U_ground', 'roofless_floor', 'drywall', '']) {
      expect(isNotFloor(n, grudd)).toBe(false);
    }
  });
  it('handles hyphenated terms and an empty list', () => {
    expect(isNotFloor('bridge-edge', ['bridge-edge'])).toBe(true);
    expect(isNotFloor('bridge', ['bridge-edge'])).toBe(false);
    expect(isNotFloor('wall', [])).toBe(false);
  });
});
