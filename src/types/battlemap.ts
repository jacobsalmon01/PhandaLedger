export interface MapToken {
  id: string;
  label: string;
  color: string;
  col: number;
  row: number;
  size: number; // grid squares: 0.5 = Tiny, 1 = Small/Medium, 2 = Large, 3 = Huge, 4 = Gargantuan
  characterId?: string;        // PC tokens: links to Character.id
  initiativeEntryId?: string;  // NPC tokens: links to InitiativeEntry.id for HP/conditions
  hidden?: boolean; // DM-only: stripped from the player broadcast, never sent over WS
  darkvision?: number; // feet; explicit per-token override. Unset falls back to the
                        // linked Character's darkvision (if any), else 0 — lets NPC/
                        // custom tokens (which have no Character) see in the dark too.
  // ── 3D eye view (optional; only used when the scene has creature models) ──
  kind?: string;    // creature kind from the scene's 3D package; unset = plain pillar
  facing?: number;  // compass degrees the figure faces at rest (0 = north, 90 = east)
  asleep?: boolean; // shown asleep (or lying) and never turns
  alert?: boolean;  // turns to the nearest party member it can see, even out of combat
  pinned?: boolean; // never turns (a chief on her throne)
  elevation?: number; // feet above the floor beneath it: flying, levitating, or up on a ledge
}

/** Vector wall: a polyline in image-pixel coordinates that blocks light.
 *  Unlike cell walls it is grid-independent — it stays glued to the map art. */
export interface WallLine {
  id: string;
  points: Array<{ x: number; y: number }>;
}

export interface MapTemplate {
  id: string;
  type: 'circle' | 'cone' | 'line' | 'cube';
  col: number;
  row: number;
  size: number;     // feet (e.g. 20 = 20ft radius, 30 = 30ft cone length)
  rotation: number; // degrees; 0 = pointing right
  color: string;
}

export type AmbientLightLevel = 'bright' | 'dim' | 'dark';

export interface MapLightSource {
  id: string;
  label: string;
  col: number;
  row: number;
  brightRadius: number;   // feet (e.g. 20)
  dimRadius: number;       // additional dim feet beyond bright (e.g. 20)
  attachedTokenId?: string;
}
