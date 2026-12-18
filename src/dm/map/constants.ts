/** Choices offered by the DM's map menus and inspector (token colours, sizes, spell areas, lights). */
import type { MapTemplate } from '../../types/battlemap';

/** NPC / custom token colours. Crimson marks enemies. */
export const TOKEN_COLORS = [
  { name: 'Cerulean', hex: '#4a6fa5' },
  { name: 'Crimson', hex: '#9b3a3a' },
  { name: 'Emerald', hex: '#4a7a3a' },
  { name: 'Amethyst', hex: '#6b4a8a' },
  { name: 'Amber', hex: '#b8703a' },
  { name: 'Teal', hex: '#3a7a7a' },
  { name: 'Gold', hex: '#c8a44e' },
  { name: 'Silver', hex: '#8a8a8a' },
];

/** Party token colours: red is kept for enemies. */
export const PC_TOKEN_COLORS = TOKEN_COLORS.filter((c) => c.name !== 'Crimson');

/** Colour of an enemy placed from the combat board. */
export const NPC_TOKEN_COLOR = '#c0392b';

export const TOKEN_SIZES = [
  { size: 0.5, label: 'Tiny' },
  { size: 1, label: 'Medium' },
  { size: 2, label: 'Large' },
  { size: 3, label: 'Huge' },
  { size: 4, label: 'Garg.', title: 'Gargantuan' },
];

export const AOE_COLORS = [
  { name: 'Flame', hex: '#e8532e' },
  { name: 'Frost', hex: '#4aa0ff' },
  { name: 'Void', hex: '#c84aff' },
  { name: 'Venom', hex: '#4add6e' },
  { name: 'Radiant', hex: '#ffd040' },
  { name: 'Storm', hex: '#40ddff' },
];

export const AOE_SHAPES: Array<{ value: MapTemplate['type']; label: string; title: string }> = [
  { value: 'circle', label: 'Circle', title: 'Circle (radius)' },
  { value: 'cone', label: 'Cone', title: 'Cone' },
  { value: 'line', label: 'Line', title: 'Line (5 ft wide)' },
  { value: 'cube', label: 'Cube', title: 'Cube' },
];

export const AOE_SIZES: Record<MapTemplate['type'], number[]> = {
  circle: [5, 10, 15, 20, 30],
  cone: [15, 30, 45, 60],
  line: [30, 60, 100],
  cube: [5, 10, 15, 20],
};

export const AOE_DEFAULTS: Record<MapTemplate['type'], number> = {
  circle: 20,
  cone: 30,
  line: 60,
  cube: 15,
};

export const LIGHT_PRESETS = [
  { label: 'Torch', bright: 20, dim: 20 },
  { label: 'Lantern', bright: 30, dim: 30 },
  { label: 'Candle', bright: 5, dim: 5 },
  { label: 'Daylight', bright: 60, dim: 60 },
];
