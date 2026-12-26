// Colour vision (2050 review step 6, K7; decision D5a, solar.io 2026-11-11): a colour-vision-safe set of the eight player colours, and "relation colours" (you, allies, enemies)
// for the minimap, the selection rings and the health bars. Both change only what is drawn: a slot keeps its colour index, and the sim and the saves never see either.
//
// "Safe" is measured, not asserted: each colour is run through the Machado, Oliveira and Fernandes (2009) model of deuteranopia, protanopia and tritanopia at full severity
// (in linear RGB), and the smallest CIEDE2000 difference between any two colours of the set (and the neutral grey the minimap draws) must stay above SAFE_MIN_DELTA_E.
// The test that holds it is packages/client/tests/ui/colorVision.test.ts.
import { PLAYER_COLORS } from './skirmishSetup';

export type PaletteId = 'standard' | 'safe';
export interface ColorOptions {
  /** Which set of eight colours the players wear on screen. */
  readonly palette: PaletteId;
  /** Minimap marks, selection rings and health bars in the relation colours instead of the player's colour (minimap) and the usual green ring and health colours. */
  readonly relations: boolean;
}
export const COLOR_DEFAULTS: ColorOptions = { palette: 'standard', relations: false };

/**
 * The bar the safe set and the relation colours clear: the smallest pairwise CIEDE2000 difference under each simulated deficiency (and with normal vision).
 *
 * Why 15 and not the plan's starting 10: a difference near 1 is a just-noticeable step for two large patches side by side, and 10 is already passed by Okabe and Ito's set
 * (10.9), which was made for printed figures. In a game the colours are 2 to 4 pixel marks on a dark, textured minimap and thin rings over terrain, seen at a glance and rarely
 * side by side, so the margin has to be much wider. 15 is the highest round bar that eight vivid, nameable colours (none darker than L* 40, none greyer than chroma 35, all
 * readable on the dark interface) still clear with room: the best set found under those limits reaches 15.5 to 17. The standard set reaches 2.8 (deuteranopia: Blue and Purple).
 */
export const SAFE_MIN_DELTA_E = 15;

/** The safe set, slot for slot with `PLAYER_COLORS` (the same names: a slot's colour is the same colour, drawn so that it stays apart from the others). */
export const SAFE_PLAYER_COLORS: readonly { name: string; hex: string }[] = ['#ffe100', '#d42a1f', '#6386ff', '#228959', '#ec861e', '#3cd0e6', '#803fc0', '#af72a1']
  .map((hex, i) => ({ name: PLAYER_COLORS[i]?.name ?? '', hex }));

/** The colour of neutral objects on the minimap (both modes). */
export const NEUTRAL_COLOR = '#9aa49a';

export type Relation = 'own' | 'ally' | 'enemy' | 'neutral';
/** Relation colours: you blue, allies yellow, enemies red (and neutral grey). */
export const RELATION_COLORS: Readonly<Record<Relation, string>> = { own: '#4da3ff', ally: '#f5d53a', enemy: '#e8402c', neutral: NEUTRAL_COLOR };
export const RELATION_NAMES: Readonly<Record<Exclude<Relation, 'neutral'>, string>> = { own: 'You', ally: 'Allies', enemy: 'Enemies' };

/** The eight player colours as drawn under a palette choice. */
export const playerPalette = (id: PaletteId): readonly { name: string; hex: string }[] => (id === 'safe' ? SAFE_PLAYER_COLORS : PLAYER_COLORS);

/** A stored value as a palette id ('standard' for anything else). */
export const paletteIdOf = (raw: string | null | undefined): PaletteId => (raw === 'safe' ? 'safe' : 'standard');

/** '#rrggbb' as 0..1 channels, for the renderer. */
export function hexRgb01(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

// ── the measure

export type Vision = 'normal' | 'deuteranopia' | 'protanopia' | 'tritanopia';
export const VISIONS: readonly Vision[] = ['normal', 'deuteranopia', 'protanopia', 'tritanopia'];

/** Machado et al. 2009, severity 1.0, applied to linear RGB. */
const MACHADO: Readonly<Record<Exclude<Vision, 'normal'>, readonly (readonly number[])[]>> = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A colour as seen with a deficiency, in linear RGB (clipped to the display's range). */
export function simulate(hex: string, vision: Vision): [number, number, number] {
  const lin = hexRgb01(hex).map(toLinear) as [number, number, number];
  if (vision === 'normal') return lin;
  const m = MACHADO[vision];
  const row = (i: number): number => Math.min(1, Math.max(0, (m[i]?.[0] ?? 0) * lin[0] + (m[i]?.[1] ?? 0) * lin[1] + (m[i]?.[2] ?? 0) * lin[2]));
  return [row(0), row(1), row(2)];
}

/** Linear sRGB to CIELAB (D65). */
export function labOfLinear([r, g, b]: readonly [number, number, number]): [number, number, number] {
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

/** CIEDE2000 (Sharma, Wu and Dalal 2005), kL = kC = kH = 1. */
export function deltaE2000(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const [l1, a1, b1] = a;
  const [l2, a2, b2] = b;
  const cBar = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)));
  const a1p = (1 + g) * a1;
  const a2p = (1 + g) * a2;
  const c1p = Math.hypot(a1p, b1);
  const c2p = Math.hypot(a2p, b2);
  const hue = (bb: number, ap: number): number => (bb === 0 && ap === 0 ? 0 : (deg(Math.atan2(bb, ap)) + 360) % 360);
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);
  const dLp = l2 - l1;
  const dCp = c2p - c1p;
  let dhp = 0;
  if (c1p * c2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(c1p * c2p) * Math.sin(rad(dhp / 2));
  const lBarP = (l1 + l2) / 2;
  const cBarP = (c1p + c2p) / 2;
  let hBarP = h1p + h2p;
  if (c1p * c2p !== 0) hBarP = Math.abs(h1p - h2p) <= 180 ? (h1p + h2p) / 2 : h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  const t = 1 - 0.17 * Math.cos(rad(hBarP - 30)) + 0.24 * Math.cos(rad(2 * hBarP)) + 0.32 * Math.cos(rad(3 * hBarP + 6)) - 0.2 * Math.cos(rad(4 * hBarP - 63));
  const dTheta = 30 * Math.exp(-(((hBarP - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cBarP ** 7 / (cBarP ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (lBarP - 50) ** 2) / Math.sqrt(20 + (lBarP - 50) ** 2);
  const sc = 1 + 0.045 * cBarP;
  const sh = 1 + 0.015 * cBarP * t;
  const rt = -Math.sin(rad(2 * dTheta)) * rc;
  return Math.sqrt((dLp / sl) ** 2 + (dCp / sc) ** 2 + (dHp / sh) ** 2 + rt * (dCp / sc) * (dHp / sh));
}

/** The closest two colours of a set as seen with `vision`: their CIEDE2000 difference and which they are. */
export function closestPair(hexes: readonly string[], vision: Vision): { deltaE: number; a: string; b: string } {
  const labs = hexes.map((h) => labOfLinear(simulate(h, vision)));
  let best = { deltaE: Infinity, a: '', b: '' };
  for (let i = 0; i < labs.length; i++) {
    for (let j = i + 1; j < labs.length; j++) {
      const d = deltaE2000(labs[i] as [number, number, number], labs[j] as [number, number, number]);
      if (d < best.deltaE) best = { deltaE: d, a: hexes[i] as string, b: hexes[j] as string };
    }
  }
  return best;
}
