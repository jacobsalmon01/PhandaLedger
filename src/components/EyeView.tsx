/**
 * EyeView — a player's "see from my token" view.
 *
 * Stands the camera on the player's own token in the map's 3D model, at eye
 * height, and follows the live battle map: when the DM moves the token, the
 * view moves with it; other creatures and lights update as they change.
 *
 * Only player-safe data is used: the terrain from the 3D package, and tokens and
 * lights from the normal player broadcast, which already has hidden tokens
 * removed. Creatures show as their models when the scene has them; the server
 * hands out a creature's model only while players can see a token of its kind.
 * Party members are height-scaled mannequins with name tags; creatures and
 * other tokens carry no names. Loaded lazily so three.js stays out of
 * the main bundle.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { useBattleMapMeta } from '../store/useBattleMapStore';
import { useStore } from '../store/useStore';
import { onScene3dInfo, onCombatActive } from '../store/wsClient';
import type { MapToken, MapLightSource } from '../types/battlemap';
import {
  validateScene3D,
  tokenCenterPx,
  cellCenterPx,
  pxToModel,
  ambientAt,
  pickFloor,
  markerHeightFt,
  eyeHeightFt,
  yawToward,
  isNotFloor,
  isCreatureKey,
  raceHeightFt,
  eyeHeightForHeightFt,
  figureLiftFt,
  creaturePose,
  creatureFacing,
  facingToRotationY,
  visibleToPlayers,
  type CreatureState,
  type Scene3DCreatureKind,
  type Scene3DPackage,
  type Scene3DInfo,
} from '../types/scene3d';

type Status = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

interface World {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  floors: THREE.Object3D[];
  markers: Map<string, Marker>;
  /** Creature models by key: the template once loaded, null if it failed. */
  models: Map<string, THREE.Object3D | null>;
  modelRequests: Map<string, number>;
  lights: THREE.Group;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  darkvision: THREE.PointLight;
  raycaster: THREE.Raycaster;
  pkg: Scene3DPackage;
  dispose: () => void;
}

interface Marker {
  group: THREE.Group;
  floor: number | null;
  /** Where the floor was last picked (model feet), to tell a step from a jump. */
  at: { x: number; z: number } | null;
  /** Current and wanted rotation of a creature figure (radians); pillars don't turn. */
  yaw: number;
  yawTarget: number | null;
}

/**
 * A token that moved at most this far (feet) is taken to have walked: it stays
 * on the surface nearest its old height (along a bridge, not dropping under it).
 * A longer move is a jump by the DM and lands on the top surface there.
 */
const STEP_FT = 12;

function stepFloor(heights: number[], prev: { floor: number | null; at: { x: number; z: number } | null }, x: number, z: number): number | null {
  const walked = prev.at !== null && Math.hypot(x - prev.at.x, z - prev.at.z) <= STEP_FT;
  return pickFloor(heights, walked ? prev.floor : null);
}

/** Wanted rotation of creature figures, approached at this many radians per second. */
const TURN_RATE = Math.PI;

const DOWN = new THREE.Vector3(0, -1, 0);

/** Heights of every upward-facing floor surface under a point, highest first. */
function floorsAt(world: World, x: number, z: number): number[] {
  world.raycaster.set(new THREE.Vector3(x, 2000, z), DOWN);
  world.raycaster.far = 4000;
  const hits = world.raycaster.intersectObjects(world.floors, true);
  const ys: number[] = [];
  for (const h of hits) {
    // Only surfaces you can stand on: skip undersides of slabs, bridges and ledges
    if (!h.face || h.face.normal.clone().transformDirection(h.object.matrixWorld).y < 0.3) continue;
    if (!ys.some((y) => Math.abs(y - h.point.y) < 0.5)) ys.push(h.point.y);
  }
  return ys;
}

function buildStarter(pkg: Scene3DPackage, scene: THREE.Scene, floors: THREE.Object3D[]) {
  if (pkg.model.format !== 'starter') return;
  for (const r of pkg.model.regions) {
    const ring = (a: [number, number][]) => a.map(([x, z]) => new THREE.Vector2(x, -z));
    const shape = new THREE.Shape(ring(r.polygon));
    shape.holes = (r.holes ?? []).map((h) => new THREE.Path(ring(h)));
    const depth = r.depth ?? 0.55;
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, r.y - depth, 0);
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: r.outdoor ? 0x718362 : 0x8a8075, side: THREE.DoubleSide }));
    scene.add(mesh);
    floors.push(mesh);
  }
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x796c5b });
  for (const w of pkg.model.walls) {
    const pts = w.points.slice();
    if (w.closed) pts.push(pts[0]);
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.01) continue;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(len, w.height, 0.3), wallMat);
      wall.position.set((ax + bx) / 2, w.y + w.height / 2, (az + bz) / 2);
      wall.rotation.y = -Math.atan2(bz - az, bx - ax);
      scene.add(wall);
    }
  }
}

async function buildGlb(pkg: Scene3DPackage, scene: THREE.Scene, floors: THREE.Object3D[]) {
  if (pkg.model.format !== 'glb') return;
  const buf = await (await fetch(pkg.model.data)).arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(buf, '');
  scene.add(gltf.scene);
  const skip = pkg.model.notFloor ?? [];
  gltf.scene.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    let p: THREE.Object3D | null = o;
    while (p) {
      if (isNotFloor(p.name, skip)) return;
      p = p.parent;
    }
    floors.push(o);
  });
}

function labelSprite(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(14,12,10,0.72)';
  g.fillRect(0, 8, 256, 48);
  g.fillStyle = '#e8dcc8';
  g.font = '600 30px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text.slice(0, 16), 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // A fixed size on screen (not in feet), so a name never swamps a figure up close
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, sizeAttenuation: false }));
  sprite.scale.set(0.12, 0.03, 1);
  sprite.center.set(0.5, 0); // sits on top of its anchor
  return sprite;
}

/** A token with no figure (not a party member, no creature model): a plain pillar, unnamed. */
function makeMarker(token: MapToken): THREE.Group {
  const g = new THREE.Group();
  const h = markerHeightFt(token.size);
  const r = Math.max(0.6, token.size * 2.5 * 0.75);
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.85, r, h, 20),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(token.color || '#799749'), roughness: 0.8 }),
  );
  body.position.y = h / 2;
  g.add(body);
  return g;
}

/**
 * A party member: the plain clay mannequin from the kit's viewers (6 ft tall as
 * built), scaled to the character's height and tinted with the token colour.
 * Ellipsoid parts: [x, y, z] centre, height, [width, depth], in feet.
 */
const MANNEQUIN: Array<[[number, number, number], number, [number, number]]> = [
  [[0, 5.55, 0], 0.9, [0.35, 0.38]],     // head
  [[0, 4.97, 0], 0.42, [0.22, 0.23]],    // neck
  [[0, 4.1, 0], 1.86, [0.8, 0.44]],      // torso
  [[0, 3.22, 0], 0.83, [0.64, 0.43]],    // hips
  ...[-1, 1].flatMap((s): Array<[[number, number, number], number, [number, number]]> => [
    [[s * 0.34, 2.24, 0], 1.92, [0.32, 0.32]],        // thigh
    [[s * 0.34, 0.92, 0], 1.68, [0.235, 0.24]],       // shin
    [[s * 0.34, 0.155, -0.12], 0.31, [0.264, 0.47]],  // foot
    [[s * 0.82, 4.1, 0], 1.45, [0.219, 0.25]],        // upper arm
    [[s * 0.875, 3.12, -0.07], 1.05, [0.175, 0.2]],   // forearm
    [[s * 0.88, 2.57, -0.11], 0.49, [0.16, 0.17]],    // hand
  ]),
];
let mannequinPart: THREE.SphereGeometry | null = null;

function makeMannequin(color: string, label: string, heightFt: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Group();
  mannequinPart ??= new THREE.SphereGeometry(1, 14, 10);
  const clay = new THREE.MeshStandardMaterial({ color: new THREE.Color(color || '#799749'), roughness: 0.9 });
  for (const [[x, y, z], h, [w, d]] of MANNEQUIN) {
    const m = new THREE.Mesh(mannequinPart, clay);
    m.scale.set(w, h / 2, d);
    m.position.set(x, y, z);
    body.add(m);
  }
  body.scale.setScalar(heightFt / 6);
  g.add(body);
  const tag = labelSprite(label || '');
  tag.position.y = heightFt + 0.3;
  g.add(tag);
  return g;
}

/**
 * A creature figure from a loaded model. The model stands at the origin facing
 * north; `lay` puts it on its back for a downed or sleeping creature that has no
 * model of its own for that. The figure turns inside `userData.turn`.
 */
function makeCreature(template: THREE.Object3D, lay: boolean): THREE.Group {
  const g = new THREE.Group();
  const turn = new THREE.Group();
  const fig = template.clone(true);
  if (lay) fig.rotation.x = Math.PI / 2;
  fig.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(fig);
  fig.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  turn.add(fig);
  g.add(turn);
  g.userData.turn = turn;
  return g;
}

/**
 * For a figure in the air: a faint line down to the floor and a shadow on it,
 * so its height reads at a glance. Hidden when the figure is on the ground.
 */
function setDrop(g: THREE.Group, lift: number): void {
  let drop = g.userData.drop as THREE.Group | undefined;
  if (!drop) {
    if (lift <= 0) return;
    drop = new THREE.Group();
    const line = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 1, 6),
      new THREE.MeshBasicMaterial({ color: 0xd9c9a8, transparent: true, opacity: 0.45, depthWrite: false }),
    );
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.9, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    drop.add(line, shadow);
    drop.userData.line = line;
    drop.userData.shadow = shadow;
    g.add(drop);
    g.userData.drop = drop;
  }
  drop.visible = lift > 0;
  if (lift <= 0) return;
  const line = drop.userData.line as THREE.Mesh;
  const shadow = drop.userData.shadow as THREE.Mesh;
  line.scale.y = lift;
  line.position.y = -lift / 2;
  shadow.position.y = -lift + 0.05;
}

async function fetchModel(key: string): Promise<THREE.Object3D | null> {
  const res = await fetch(`/battle-map-3d/model/${encodeURIComponent(key)}`, { cache: 'no-store' });
  if (!res.ok) return null;
  const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), '');
  return gltf.scene;
}

/** Shortest signed angle from a to b, radians. */
function angleTo(a: number, b: number): number {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

export default function EyeView({ onClose }: { onClose: () => void }) {
  const meta = useBattleMapMeta();
  const { characters, selectedId, initiative } = useStore();
  const hostRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<World | null>(null);
  const viewRef = useRef({ yaw: 0, pitch: -0.05, floor: null as number | null, at: null as { x: number; z: number } | null, aimed: false });
  const animRef = useRef<number | null>(null);
  const glideRef = useRef<{ from: THREE.Vector3; to: THREE.Vector3; t0: number } | null>(null);
  const [combat, setCombat] = useState(false);
  const [kinds, setKinds] = useState<{ key: string; table: Record<string, Scene3DCreatureKind> }>({ key: '', table: {} });
  // Bumped when a creature model finishes loading, so the figures are rebuilt
  const [modelsLoaded, setModelsLoaded] = useState(0);
  const [info, setInfo] = useState<Scene3DInfo | null>(null);
  // Load result per model version; anything else is "still loading".
  const [loaded, setLoaded] = useState<{ stamp: string; status: Status } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const status: Status = !info
    ? { kind: 'error', message: 'This map has no 3D model.' }
    : loaded?.stamp === info.stamp ? loaded.status : { kind: 'loading' };

  useEffect(() => onScene3dInfo(setInfo), []);
  useEffect(() => onCombatActive(setCombat), []);

  // What a player would see on the 2D map: no hidden tokens (never sent) and nothing under fog
  const visibleTokens = useMemo(() => meta.tokens.filter((t) => visibleToPlayers(t, meta)), [meta]);
  const kindsWanted = useMemo(
    () => [...new Set(visibleTokens.filter((t) => !t.characterId && t.kind).map((t) => t.kind as string))].sort().join(','),
    [visibleTokens],
  );

  // Pose variants for the creature kinds in view (the server answers only for visible ones)
  useEffect(() => {
    if (!info?.creatures || !kindsWanted) return;
    const key = `${info.stamp}|${kindsWanted}`;
    let cancelled = false;
    fetch('/battle-map-3d/kinds', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : {}))
      .then((raw: unknown) => {
        if (cancelled || !raw || typeof raw !== 'object') return;
        const table: Record<string, Scene3DCreatureKind> = {};
        for (const [k, v] of Object.entries(raw as Record<string, Record<string, unknown>>)) {
          if (!isCreatureKey(k) || !v || !isCreatureKey(v.idle)) continue;
          table[k] = {
            idle: v.idle,
            ...(isCreatureKey(v.asleep) ? { asleep: v.asleep } : {}),
            ...(isCreatureKey(v.downed) ? { downed: v.downed } : {}),
            ...(isCreatureKey(v.combat) ? { combat: v.combat } : {}),
          };
        }
        setKinds({ key, table });
      })
      .catch(() => { /* figures stay pillars */ });
    return () => { cancelled = true; };
  }, [info?.stamp, info?.creatures, kindsWanted]);

  const own = useMemo(
    () => (selectedId ? meta.tokens.find((t) => t.characterId === selectedId) ?? null : null),
    [meta.tokens, selectedId],
  );
  const ownCharacter = characters.find((c) => c.id === selectedId) ?? null;
  const darkvisionFt = own ? (own.darkvision ?? ownCharacter?.darkvision ?? 0) : 0;

  // Standing in darkness with no light and no darkvision: say so rather than show a black screen.
  const blind = useMemo(() => {
    if (!own || darkvisionFt > 0 || ambientAt(meta, own.col, own.row) !== 'dark') return false;
    const grid = { gridCellSize: meta.gridCellSize, gridOffsetX: meta.gridOffsetX, gridOffsetY: meta.gridOffsetY };
    const at = tokenCenterPx(grid, own);
    return !meta.lightSources.some((ls) => {
      const carrier = ls.attachedTokenId ? meta.tokens.find((t) => t.id === ls.attachedTokenId) : undefined;
      const lp = carrier ? tokenCenterPx(grid, carrier) : cellCenterPx(grid, ls.col, ls.row);
      const ft = (Math.hypot(lp.x - at.x, lp.y - at.y) / grid.gridCellSize) * 5;
      return ft <= (ls.brightRadius || 0) + (ls.dimRadius || 0);
    });
  }, [meta, own, darkvisionFt]);

  // ── Load the package and build the world (again if the DM swaps models) ──
  useEffect(() => {
    if (!info) return;
    const stamp = info.stamp;
    const setStatus = (st: Status) => setLoaded({ stamp, status: st });
    let cancelled = false;
    (async () => {
      let pkg: Scene3DPackage | null = null;
      try {
        const res = await fetch('/battle-map-3d', { cache: 'no-store' });
        if (res.ok) pkg = validateScene3D(await res.json());
      } catch { /* handled below */ }
      if (cancelled) return;
      if (!pkg) {
        setStatus({ kind: 'error', message: 'Could not load the 3D model.' });
        return;
      }
      const host = hostRef.current!;
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      host.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 3000);
      camera.rotation.order = 'YXZ';
      const hemi = new THREE.HemisphereLight(0xfff2db, 0x6a6458, 1.8);
      const sun = new THREE.DirectionalLight(0xffefd5, 2);
      sun.position.set(40, 120, 60);
      const darkvision = new THREE.PointLight(0xc8ccd2, 30, 60, 1);
      const lights = new THREE.Group();
      scene.add(hemi, sun, darkvision, lights);
      const floors: THREE.Object3D[] = [];
      try {
        if (pkg.model.format === 'glb') await buildGlb(pkg, scene, floors);
        else buildStarter(pkg, scene, floors);
      } catch {
        renderer.dispose();
        renderer.domElement.remove();
        if (!cancelled) setStatus({ kind: 'error', message: 'The 3D model could not be read.' });
        return;
      }
      if (cancelled) {
        renderer.dispose();
        renderer.domElement.remove();
        return;
      }
      const world: World = {
        renderer, scene, camera, floors, lights, hemi, sun, darkvision, pkg,
        markers: new Map(),
        models: new Map(),
        modelRequests: new Map(),
        raycaster: new THREE.Raycaster(),
        dispose: () => {
          scene.traverse((o) => {
            const m = o as THREE.Mesh;
            m.geometry?.dispose?.();
            const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
            mats.forEach((mat) => {
              (mat as THREE.MeshStandardMaterial).map?.dispose();
              mat.dispose();
            });
          });
          for (const m of world.models.values()) {
            m?.traverse((o) => {
              const mesh = o as THREE.Mesh;
              mesh.geometry?.dispose?.();
              const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
              mats.forEach((mat) => {
                (mat as THREE.MeshStandardMaterial).map?.dispose();
                mat.dispose();
              });
            });
          }
          renderer.dispose();
          renderer.domElement.remove();
        },
      };
      worldRef.current = world;
      viewRef.current = { yaw: 0, pitch: -0.05, floor: null, at: null, aimed: false };
      setStatus({ kind: 'ready' });
    })();
    return () => {
      cancelled = true;
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
      worldRef.current?.dispose();
      worldRef.current = null;
    };
  }, [info?.stamp]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Draw ──
  const draw = () => {
    const w = worldRef.current;
    const host = hostRef.current;
    if (!w || !host) return;
    const { clientWidth: width, clientHeight: height } = host;
    if (width === 0 || height === 0) return;
    const size = w.renderer.getSize(new THREE.Vector2());
    if (size.x !== width || size.y !== height) {
      w.renderer.setSize(width, height);
      w.camera.aspect = width / height;
      w.camera.updateProjectionMatrix();
    }
    w.camera.rotation.set(viewRef.current.pitch, viewRef.current.yaw, 0);
    w.renderer.render(w.scene, w.camera);
  };

  useEffect(() => {
    const onResize = () => draw();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  });

  // ── Animation: the camera glides to a moved token; creatures turn ──
  const kick = () => {
    if (animRef.current !== null) return;
    let last = performance.now();
    const tick = () => {
      const w = worldRef.current;
      if (!w) { animRef.current = null; return; }
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      let busy = false;
      const glide = glideRef.current;
      if (glide) {
        const k = Math.min(1, (now - glide.t0) / 350);
        w.camera.position.lerpVectors(glide.from, glide.to, k * k * (3 - 2 * k));
        if (k < 1) busy = true;
        else glideRef.current = null;
      }
      w.darkvision.position.copy(w.camera.position);
      for (const m of w.markers.values()) {
        const turn = m.group.userData.turn as THREE.Group | undefined;
        if (!turn || m.yawTarget === null) continue;
        const d = angleTo(m.yaw, m.yawTarget);
        const stepBy = TURN_RATE * dt;
        m.yaw = Math.abs(d) <= stepBy ? m.yawTarget : m.yaw + Math.sign(d) * stepBy;
        turn.rotation.y = m.yaw;
        if (m.yaw !== m.yawTarget) busy = true;
      }
      draw();
      animRef.current = busy ? requestAnimationFrame(tick) : null;
    };
    animRef.current = requestAnimationFrame(tick);
  };

  // ── Follow the live map: own position, other creatures, lights, daylight ──
  useEffect(() => {
    const w = worldRef.current;
    if (!w || status.kind !== 'ready') return;
    const grid = { gridCellSize: meta.gridCellSize, gridOffsetX: meta.gridOffsetX, gridOffsetY: meta.gridOffsetY };
    const toModel = (p: { x: number; y: number }) => pxToModel(w.pkg, p);

    // A creature's model, loading it on first use; undefined while it loads
    const model = (key: string): THREE.Object3D | null | undefined => {
      if (w.models.has(key)) return w.models.get(key);
      const tried = w.modelRequests.get(key);
      if (tried !== undefined && performance.now() - tried < 5000) return undefined;
      w.modelRequests.set(key, performance.now());
      fetchModel(key)
        .then((m) => {
          if (worldRef.current !== w) return;
          if (m) w.models.set(key, m); // a refusal (not in view yet) is retried on a later update
          setModelsLoaded((n) => n + 1);
        })
        .catch(() => { w.models.set(key, null); });
      return undefined;
    };

    const stateOf = (t: MapToken): CreatureState => {
      const entry = t.initiativeEntryId ? initiative.find((e) => e.id === t.initiativeEntryId) : undefined;
      const lying = (entry?.conditions ?? []).some((c) => /^(unconscious|prone)$/i.test(c.name));
      const out = !!entry && (entry.maxHp ?? 0) > 0 && (entry.hp ?? 0) <= 0;
      return { asleep: !!t.asleep, down: out || lying, combat };
    };

    // Party members a creature may turn toward (scene px); the player's own token counts
    const party = visibleTokens.filter((t) => t.characterId).map((t) => tokenCenterPx(grid, t));
    if (own && !visibleTokens.some((t) => t.id === own.id)) party.push(tokenCenterPx(grid, own));

    // Everyone else a player could see on the 2D map
    const seen = new Set<string>();
    for (const t of visibleTokens) {
      if (own && t.id === own.id) continue;
      seen.add(t.id);
      const px = tokenCenterPx(grid, t);
      const pos = toModel(px);
      const kind = !t.characterId && t.kind ? kinds.table[t.kind] : undefined;
      const st = kind ? stateOf(t) : null;
      const look = kind && st ? creaturePose(kind, st) : null;
      const template = look ? model(look.key) : null;
      const member = t.characterId ? characters.find((c) => c.id === t.characterId) : undefined;
      const heightFt = member ? raceHeightFt(member.race) : 0;
      const appearance = look && template
        ? `c|${look.key}|${look.lay}`
        : member
          ? `m|${t.color}|${t.label}|${heightFt.toFixed(2)}`
          : `p|${t.size}|${t.color}`;
      const prev = w.markers.get(t.id);
      let entry = prev;
      if (!prev || prev.group.userData.appearance !== appearance) {
        if (prev) w.scene.remove(prev.group);
        const group = look && template
          ? makeCreature(template, look.lay)
          : member
            ? makeMannequin(t.color, t.label, heightFt)
            : makeMarker(t);
        group.userData.appearance = appearance;
        group.userData.look = look && template ? `${look.key}${look.lay ? '/lying' : ''}` : member ? 'mannequin' : 'pillar';
        // Keep the old floor and facing so a pose change doesn't jump or spin
        entry = { group, floor: prev?.floor ?? null, at: prev?.at ?? null, yaw: prev?.yaw ?? 0, yawTarget: prev?.yawTarget ?? null };
        w.markers.set(t.id, entry);
        w.scene.add(group);
      }
      if (!entry) continue;
      entry.floor = stepFloor(floorsAt(w, pos.x, pos.z), entry, pos.x, pos.z) ?? entry.floor ?? 0;
      entry.at = { x: pos.x, z: pos.z };
      const lift = figureLiftFt(t, st?.down ?? false);
      entry.group.position.set(pos.x, entry.floor + lift, pos.z);
      entry.group.userData.lift = lift;
      setDrop(entry.group, lift);
      const turn = entry.group.userData.turn as THREE.Group | undefined;
      if (turn && st) {
        const target = facingToRotationY(creatureFacing(t, st, px, party, meta.wallLines));
        if (entry.yawTarget === null) entry.yaw = target; // a new figure appears already facing its way
        entry.yawTarget = target;
        turn.rotation.y = entry.yaw;
      } else {
        entry.yawTarget = null;
      }
    }
    for (const [id, entry] of w.markers) {
      if (!seen.has(id)) {
        w.scene.remove(entry.group);
        w.markers.delete(id);
      }
    }

    // Lights from the live map; carried lights follow their carrier
    w.lights.clear();
    for (const ls of meta.lightSources as MapLightSource[]) {
      const carrier = ls.attachedTokenId ? meta.tokens.find((t) => t.id === ls.attachedTokenId) : undefined;
      const p = toModel(carrier ? tokenCenterPx(grid, carrier) : cellCenterPx(grid, ls.col, ls.row));
      const floor = (carrier && own && carrier.id === own.id && viewRef.current.floor != null
        ? viewRef.current.floor
        : pickFloor(floorsAt(w, p.x, p.z)) ?? 0) + (carrier ? figureLiftFt(carrier) : 0);
      const reach = (ls.brightRadius || 0) + (ls.dimRadius || 0);
      if (reach <= 0) continue;
      const light = new THREE.PointLight(0xffb070, ls.brightRadius > 0 ? 70 : 30, reach, 1.35);
      light.position.set(p.x, floor + 4, p.z);
      w.lights.add(light);
    }

    // Own position and daylight
    if (own) {
      const target = toModel(tokenCenterPx(grid, own));
      // Off the model (a token parked in solid rock) keeps the last floor rather than dropping to 0
      const floor = stepFloor(floorsAt(w, target.x, target.z), viewRef.current, target.x, target.z) ?? viewRef.current.floor ?? 0;
      viewRef.current.floor = floor;
      viewRef.current.at = { x: target.x, z: target.z };
      // A party member sees from their own eye level (a halfling's view is lower than a human's)
      const ownHeight = ownCharacter ? raceHeightFt(ownCharacter.race) : null;
      // A flying or levitating token sees from that height above the floor
      const eye = new THREE.Vector3(target.x, floor + figureLiftFt(own) + (ownHeight ? eyeHeightForHeightFt(ownHeight) : eyeHeightFt(own.size)), target.z);
      if (rootRef.current) rootRef.current.dataset.eyeFt = String(Math.round((ownHeight ? eyeHeightForHeightFt(ownHeight) : eyeHeightFt(own.size)) * 100) / 100);
      if (!viewRef.current.aimed) {
        // First look: toward the nearest creature in view range (party members
        // only when no creature is near), else north
        let best: { d: number; x: number; z: number } | null = null;
        for (const t of visibleTokens) {
          if (t.id === own.id) continue;
          const p = toModel(tokenCenterPx(grid, t));
          // Party members count as farther away, so a creature wins when there is one
          const d = Math.hypot(p.x - target.x, p.z - target.z) + (t.characterId ? 1000 : 0);
          if (d % 1000 > 1 && d % 1000 < 90 && (!best || d < best.d)) best = { d, ...p };
        }
        if (best) viewRef.current.yaw = yawToward(target, best);
        viewRef.current.aimed = true;
        w.camera.position.copy(eye);
      }
      const level = ambientAt(meta, own.col, own.row);
      // Exposed for tests and troubleshooting: which surface the token stands on
      if (rootRef.current) rootRef.current.dataset.floorFt = String(Math.round(floor * 10) / 10);
      w.hemi.intensity = level === 'bright' ? 1.8 : level === 'dim' ? 0.45 : 0.06;
      w.sun.visible = level === 'bright';
      w.scene.background = new THREE.Color(level === 'bright' ? 0xa9c4d6 : 0x07090a);
      w.darkvision.visible = level !== 'bright' && darkvisionFt > 0;
      w.darkvision.distance = Math.max(1, darkvisionFt);
      // Glide to the new spot so a moved token reads as movement, not a cut
      if (!w.camera.position.equals(eye)) glideRef.current = { from: w.camera.position.clone(), to: eye, t0: performance.now() };
    }
    if (rootRef.current) {
      // Exposed for tests: how many creatures show as models, and their facings in degrees
      const figures = [...w.markers.entries()].filter(([, m]) => m.group.userData.turn);
      rootRef.current.dataset.figures = String(figures.length);
      rootRef.current.dataset.lifts = [...w.markers.entries()]
        .filter(([, m]) => (m.group.userData.lift ?? 0) > 0)
        .map(([id, m]) => `${id}:${m.group.userData.lift}`)
        .join(' ');
      rootRef.current.dataset.party = [...w.markers.entries()]
        .filter(([, m]) => m.group.userData.look === 'mannequin')
        .map(([id, m]) => `${id}:${(m.group.userData.appearance as string).split('|')[3]}`)
        .join(' ');
      rootRef.current.dataset.facings = figures
        .map(([id, m]) => `${id}:${Math.round((((-(m.yawTarget ?? 0) * 180) / Math.PI) % 360 + 360) % 360)}:${m.group.userData.look}`)
        .join(' ');
    }
    draw();
    kick();
  }, [meta, own, status.kind, darkvisionFt, visibleTokens, kinds, combat, initiative, modelsLoaded, characters, ownCharacter]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Look around by dragging ──
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let last: { x: number; y: number } | null = null;
    const down = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      host.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      viewRef.current.yaw += (e.clientX - last.x) * 0.005;
      viewRef.current.pitch = Math.max(-1.4, Math.min(1.4, viewRef.current.pitch + (e.clientY - last.y) * 0.005));
      last = { x: e.clientX, y: e.clientY };
      draw();
    };
    const up = () => { last = null; };
    host.addEventListener('pointerdown', down);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerup', up);
    host.addEventListener('pointercancel', up);
    return () => {
      host.removeEventListener('pointerdown', down);
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerup', up);
      host.removeEventListener('pointercancel', up);
    };
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const name = ownCharacter?.name || own?.label || 'Your token';
  let note: string | null = null;
  if (status.kind === 'loading') note = 'Loading the 3D map…';
  else if (status.kind === 'error') note = status.message;
  else if (!own) note = 'Your token is not on the map right now.';
  else if (blind) note = 'It is pitch dark here. You have no light and no darkvision.';

  return (
    <div ref={rootRef} className="eye-view" role="dialog" aria-label="View from your token">
      <div ref={hostRef} className="eye-view__canvas" />
      <div className="eye-view__bar">
        <span className="eye-view__title">{name}</span>
        {status.kind === 'ready' && own && <span className="eye-view__live">Live</span>}
        <button className="eye-view__close" onClick={onClose} title="Close (Esc)" aria-label="Close">{'×'}</button>
      </div>
      {note ? (
        <div className="eye-view__note">{note}</div>
      ) : (
        <div className="eye-view__hint">Drag to look around</div>
      )}
    </div>
  );
}
