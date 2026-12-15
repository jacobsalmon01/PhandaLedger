/**
 * EyeView — a player's "see from my token" view.
 *
 * Stands the camera on the player's own token in the map's 3D model, at eye
 * height, and follows the live battle map: when the DM moves the token, the
 * view moves with it; other creatures and lights update as they change.
 *
 * Only player-safe data is used: the 3D package is geometry only, and the
 * tokens and lights come from the normal player broadcast, which already has
 * hidden tokens removed. Loaded lazily so three.js stays out of the main bundle.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { useBattleMapMeta } from '../store/useBattleMapStore';
import { useStore } from '../store/useStore';
import { onScene3dInfo } from '../store/wsClient';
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
  type Scene3DPackage,
  type Scene3DInfo,
} from '../types/scene3d';

type Status = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; message: string };

interface World {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  floors: THREE.Object3D[];
  markers: Map<string, { group: THREE.Group; floor: number | null }>;
  lights: THREE.Group;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  darkvision: THREE.PointLight;
  raycaster: THREE.Raycaster;
  pkg: Scene3DPackage;
  dispose: () => void;
}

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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true }));
  sprite.scale.set(4, 1, 1);
  return sprite;
}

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
  const label = labelSprite(token.label || '');
  label.position.y = h + 1;
  g.add(label);
  g.userData.key = `${token.size}|${token.color}|${token.label}`;
  return g;
}

export default function EyeView({ onClose }: { onClose: () => void }) {
  const meta = useBattleMapMeta();
  const { characters, selectedId } = useStore();
  const hostRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<World | null>(null);
  const viewRef = useRef({ yaw: 0, pitch: -0.05, floor: null as number | null, aimed: false });
  const animRef = useRef<number | null>(null);
  const [info, setInfo] = useState<Scene3DInfo | null>(null);
  // Load result per model version; anything else is "still loading".
  const [loaded, setLoaded] = useState<{ stamp: string; status: Status } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const status: Status = !info
    ? { kind: 'error', message: 'This map has no 3D model.' }
    : loaded?.stamp === info.stamp ? loaded.status : { kind: 'loading' };

  useEffect(() => onScene3dInfo(setInfo), []);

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
          renderer.dispose();
          renderer.domElement.remove();
        },
      };
      worldRef.current = world;
      viewRef.current = { yaw: 0, pitch: -0.05, floor: null, aimed: false };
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

  // ── Follow the live map: own position, other creatures, lights, daylight ──
  useEffect(() => {
    const w = worldRef.current;
    if (!w || status.kind !== 'ready') return;
    const grid = { gridCellSize: meta.gridCellSize, gridOffsetX: meta.gridOffsetX, gridOffsetY: meta.gridOffsetY };
    const toModel = (p: { x: number; y: number }) => pxToModel(w.pkg, p);

    // Other creatures (players only ever receive non-hidden tokens)
    const seen = new Set<string>();
    for (const t of meta.tokens) {
      if (own && t.id === own.id) continue;
      seen.add(t.id);
      const pos = toModel(tokenCenterPx(grid, t));
      let entry = w.markers.get(t.id);
      const key = `${t.size}|${t.color}|${t.label}`;
      if (entry && entry.group.userData.key !== key) {
        w.scene.remove(entry.group);
        entry = undefined;
      }
      if (!entry) {
        entry = { group: makeMarker(t), floor: null };
        w.markers.set(t.id, entry);
        w.scene.add(entry.group);
      }
      entry.floor = pickFloor(floorsAt(w, pos.x, pos.z), entry.floor) ?? entry.floor ?? 0;
      entry.group.position.set(pos.x, entry.floor, pos.z);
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
      const floor = carrier && own && carrier.id === own.id && viewRef.current.floor != null
        ? viewRef.current.floor
        : pickFloor(floorsAt(w, p.x, p.z)) ?? 0;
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
      const floor = pickFloor(floorsAt(w, target.x, target.z), viewRef.current.floor) ?? viewRef.current.floor ?? 0;
      viewRef.current.floor = floor;
      const eye = new THREE.Vector3(target.x, floor + eyeHeightFt(own.size), target.z);
      if (!viewRef.current.aimed) {
        // First look: toward the nearest creature in view range, else north
        let best: { d: number; x: number; z: number } | null = null;
        for (const t of meta.tokens) {
          if (t.id === own.id) continue;
          const p = toModel(tokenCenterPx(grid, t));
          const d = Math.hypot(p.x - target.x, p.z - target.z);
          if (d > 1 && d < 90 && (!best || d < best.d)) best = { d, ...p };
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
      const start = w.camera.position.clone();
      const t0 = performance.now();
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 350);
        w.camera.position.lerpVectors(start, eye, k * k * (3 - 2 * k));
        w.darkvision.position.copy(w.camera.position);
        draw();
        animRef.current = k < 1 ? requestAnimationFrame(step) : null;
      };
      step();
    } else {
      draw();
    }
  }, [meta, own, status.kind, darkvisionFt]);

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
