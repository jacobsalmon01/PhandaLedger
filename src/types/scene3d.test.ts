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
  creaturePose,
  creatureFacing,
  bearingDeg,
  facingToRotationY,
  turnDeg,
  lineOfSight,
  tokenCells,
  visibleToPlayers,
  raceHeightFt,
  eyeHeightForHeightFt,
  figureLiftFt,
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

const GLB = 'data:model/gltf-binary;base64,AAAA';
function withCreatures(creatures: unknown) {
  return { ...starter(), creatures };
}

describe('validateScene3D creatures', () => {
  const good = {
    models: { giant: { data: GLB }, 'giant-sleep': { data: GLB } },
    kinds: { giant: { idle: 'giant', asleep: 'giant-sleep' } },
  };
  it('keeps a well-formed creature table', () => {
    const v = validateScene3D(withCreatures(good));
    expect(v?.creatures?.kinds.giant).toEqual({ idle: 'giant', asleep: 'giant-sleep' });
    expect(Object.keys(v!.creatures!.models)).toEqual(['giant', 'giant-sleep']);
  });
  it('drops creatures that point at missing models or bad keys, but keeps the terrain', () => {
    expect(validateScene3D(withCreatures({ ...good, kinds: { giant: { idle: 'ogre' } } }))?.creatures).toBeUndefined();
    expect(validateScene3D(withCreatures({ ...good, kinds: { 'Bad Key': { idle: 'giant' } } }))?.creatures).toBeUndefined();
    expect(validateScene3D(withCreatures({ models: { giant: { data: 'http://x' } }, kinds: { giant: { idle: 'giant' } } }))?.creatures).toBeUndefined();
    expect(validateScene3D(withCreatures(good))?.model.format).toBe('starter');
  });
  it('drops unknown fields inside a kind', () => {
    const v = validateScene3D(withCreatures({ models: good.models, kinds: { giant: { idle: 'giant', secret: 'x' } } }));
    expect(v?.creatures?.kinds.giant).toEqual({ idle: 'giant' });
  });
});

describe('creaturePose', () => {
  const full = { idle: 'gob', asleep: 'gob-sleep', downed: 'gob-prone', combat: 'gob-fight' };
  const bare = { idle: 'gob' };
  const st = (o: Partial<{ asleep: boolean; down: boolean; combat: boolean }>) => ({ asleep: false, down: false, combat: false, ...o });
  it('uses the variant for each state', () => {
    expect(creaturePose(full, st({}))).toEqual({ pose: 'idle', key: 'gob', lay: false });
    expect(creaturePose(full, st({ combat: true }))).toEqual({ pose: 'combat', key: 'gob-fight', lay: false });
    expect(creaturePose(full, st({ asleep: true, combat: true }))).toEqual({ pose: 'asleep', key: 'gob-sleep', lay: false });
    expect(creaturePose(full, st({ down: true, asleep: true }))).toEqual({ pose: 'downed', key: 'gob-prone', lay: false });
  });
  it('falls back to idle, laid down when it should be lying', () => {
    expect(creaturePose(bare, st({ combat: true })).key).toBe('gob');
    expect(creaturePose(bare, st({ down: true }))).toEqual({ pose: 'downed', key: 'gob', lay: true });
    expect(creaturePose(bare, st({ asleep: true }))).toEqual({ pose: 'asleep', key: 'gob', lay: true });
  });
});

describe('facing', () => {
  it('measures compass bearings with +z south', () => {
    expect(bearingDeg({ x: 0, z: 0 }, { x: 0, z: -5 })).toBe(0);
    expect(bearingDeg({ x: 0, z: 0 }, { x: 5, z: 0 })).toBe(90);
    expect(bearingDeg({ x: 0, z: 0 }, { x: 0, z: 5 })).toBe(180);
    expect(bearingDeg({ x: 0, z: 0 }, { x: -5, z: 0 })).toBe(270);
  });
  it('turns a north-facing model to the bearing', () => {
    // rotation.y = θ maps north (0,0,-1) to (-sin θ, 0, -cos θ); east needs θ = −90°
    const r = facingToRotationY(90);
    expect(-Math.sin(r)).toBeCloseTo(1);
    expect(-Math.cos(r)).toBeCloseTo(0);
  });
  it('takes the short way round', () => {
    expect(turnDeg(350, 10)).toBe(20);
    expect(turnDeg(10, 350)).toBe(-20);
    expect(turnDeg(0, 180)).toBe(180);
  });

  const wall = [{ points: [{ x: 10, y: -10 }, { x: 10, y: 10 }] }];
  const st = { asleep: false, down: false, combat: true };
  it('turns to the nearest party member it can see', () => {
    const party = [{ x: 0, y: -30 }, { x: 20, y: 0 }]; // east one is nearer but behind a wall
    expect(lineOfSight(wall, { x: 0, y: 0 }, { x: 20, y: 0 })).toBe(false);
    expect(creatureFacing({ facing: 90 }, st, { x: 0, y: 0 }, party, wall)).toBe(0);
  });
  it('keeps its placed facing when calm, pinned, asleep, down or with no one in sight', () => {
    const party = [{ x: 0, y: -30 }];
    expect(creatureFacing({ facing: 135 }, { ...st, combat: false }, { x: 0, y: 0 }, party, [])).toBe(135);
    expect(creatureFacing({ facing: 135, pinned: true }, st, { x: 0, y: 0 }, party, [])).toBe(135);
    expect(creatureFacing({ facing: 135 }, { ...st, asleep: true }, { x: 0, y: 0 }, party, [])).toBe(135);
    expect(creatureFacing({ facing: 135 }, { ...st, down: true }, { x: 0, y: 0 }, party, [])).toBe(135);
    expect(creatureFacing({ facing: 135 }, st, { x: 0, y: 0 }, [{ x: 20, y: 0 }], wall)).toBe(135);
  });
  it('turns when alert even out of combat', () => {
    expect(creatureFacing({ facing: 0, alert: true }, { ...st, combat: false }, { x: 0, y: 0 }, [{ x: 0, y: 30 }], [])).toBe(180);
  });
});

describe('visibility', () => {
  it('lists the cells a token covers', () => {
    expect(tokenCells({ col: 2, row: 3, size: 1 })).toEqual(['2,3']);
    expect(tokenCells({ col: 2, row: 3, size: 0.5 })).toEqual(['2,3']);
    expect(tokenCells({ col: 0, row: 0, size: 2 }).sort()).toEqual(['0,0', '0,1', '1,0', '1,1']);
  });
  it('hides hidden tokens and tokens wholly under fog', () => {
    const fog = { fogEnabled: true, fogRevealed: ['1,1'] };
    expect(visibleToPlayers({ col: 0, row: 0, size: 1 }, fog)).toBe(false);
    expect(visibleToPlayers({ col: 0, row: 0, size: 2 }, fog)).toBe(true);
    expect(visibleToPlayers({ col: 0, row: 0, size: 1, hidden: true }, { fogEnabled: false, fogRevealed: [] })).toBe(false);
    expect(visibleToPlayers({ col: 5, row: 5, size: 1 }, { fogEnabled: false, fogRevealed: [] })).toBe(true);
  });
});

describe('race heights', () => {
  const inches = (ft: number) => Math.round(ft * 12);
  it('uses the PHB table averages for the party', () => {
    expect(inches(raceHeightFt('Hill Dwarf'))).toBe(49);          // 4'1"
    expect(inches(raceHeightFt('Lightfoot Halfling'))).toBe(36);  // 3'0"
    expect(inches(raceHeightFt('Human'))).toBe(67);               // 5'7"
    expect(inches(raceHeightFt('High Elf'))).toBe(65);            // 5'5"
    expect(inches(raceHeightFt('Wood Elf'))).toBe(65);            // 5'5"
  });
  it('tells similar names apart and falls back to the human average', () => {
    expect(inches(raceHeightFt('Half-Elf'))).toBe(66);
    expect(inches(raceHeightFt('Drow'))).toBe(60);
    expect(inches(raceHeightFt('Mountain Dwarf'))).toBe(53);
    expect(inches(raceHeightFt(''))).toBe(67);
    expect(inches(raceHeightFt('Warforged'))).toBe(67);
  });
  it('puts the eyes just under the crown', () => {
    expect(eyeHeightForHeightFt(6)).toBeCloseTo(5.52);
    expect(eyeHeightForHeightFt(3)).toBeCloseTo(2.76);
  });
});

describe('figureLiftFt', () => {
  it('lifts a flying token by its height setting', () => {
    expect(figureLiftFt({ elevation: 30 })).toBe(30);
    expect(figureLiftFt({})).toBe(0);
    expect(figureLiftFt({ elevation: -5 })).toBe(0);
  });
  it('drops a downed creature to the floor', () => {
    expect(figureLiftFt({ elevation: 30 }, true)).toBe(0);
  });
});
