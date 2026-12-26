// The in-code stub map (Milestone 3 plan 6.5, 8.3 step 3): a synthetic 8x8-cell playable area inside a one-cell border,
// with three textures (solid red, solid green, a four-colour quadrant texture that makes orientation visible), one cell
// of every blend shape, a three-way cell, a cliff cell, a cell split on the other diagonal over a lit bump, and a pool
// of water. No game data. `stubProbes()` lists the points whose screen colour the browser QA reads and the colour the
// reference code (blendAlpha.ts, lighting.ts) predicts for each.
import { encodeCell, type Cell, type MapLookV0, type MapV0, type WaterSettingsV0, type LightV0 } from '@threat-command/packs';
import type { RgbaImage } from '@threat-command/formats';
import { blendAlpha, interpolateCell } from './blendAlpha';
import { terrainLighting, terrainVertexColors, waterColor } from './lighting';
import { shoreOpacity } from './waterGeometry';
import type { TerrainInput } from './terrainView';

export const STUB_SAMPLES = 11;
export const STUB_BORDER = 1;
const CELLS = STUB_SAMPLES - 1;

const SLOT_RED = 0;
const SLOT_GREEN = 1;
const SLOT_QUAD = 2;

export const STUB_MACRO_LEVEL = 204; // the stub macro texture is a solid grey of this level (x0.8)
export const STUB_WATER_TEXTURE: [number, number, number] = [80, 120, 220];
export const STUB_WATER_HEIGHT = 2;
export const STUB_WATER_D = 8;
export const STUB_WATER_MIN_OPACITY = 0.6;

const RED: [number, number, number] = [255, 0, 0];
const GREEN: [number, number, number] = [0, 255, 0];
// quadrant texture: image row 0 is the top. A cell (x, y) shows quadrant (x odd ? right : left, y odd ? top : bottom).
const QUAD = { bottomLeft: [0, 0, 255], bottomRight: [255, 255, 0], topLeft: [0, 255, 255], topRight: [255, 0, 255] } as const satisfies Record<string, [number, number, number]>;

function solid(rgb: readonly [number, number, number], size = 64): RgbaImage {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  return { width: size, height: size, data };
}

function quadrants(): RgbaImage {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const top = y < size / 2;
      const right = x >= size / 2;
      const c = top ? (right ? QUAD.topRight : QUAD.topLeft) : (right ? QUAD.bottomRight : QUAD.bottomLeft);
      data.set([c[0], c[1], c[2], 255], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

/** Light 0 of every time of day; lights 1 and 2 contribute nothing. Light comes from the west and above. */
export const STUB_LIGHTS: LightV0[] = [
  { ambient: [0.3, 0.3, 0.3], diffuse: [0.7, 0.7, 0.7], direction: [-0.8, 0, -0.6] },
  { ambient: [0, 0, 0], diffuse: [0, 0, 0], direction: [0, 0, -1] },
  { ambient: [0, 0, 0], diffuse: [0, 0, 0], direction: [0, 0, -1] },
];

function heightGrid(): Uint8Array {
  const h = new Uint8Array(STUB_SAMPLES * STUB_SAMPLES);
  h[5 * STUB_SAMPLES + 7] = 100; // sample (7,5)
  h[6 * STUB_SAMPLES + 6] = 100; // sample (6,6)
  return h; // south-first
}

/** The cell layout, by (x, y) from the south-west corner including the border ring. */
function cellAt(x: number, y: number): Cell {
  const base: Cell = { base: SLOT_RED, geomFlip: false, blend: null, extra: null, cliff: 0 };
  const key = `${x},${y}`;
  switch (key) {
    case '3,1': return { ...base, base: SLOT_GREEN };
    case '5,1': return { ...base, blend: { slot: SLOT_GREEN, corners: 0b0110, flip: false } };       // horizontal, right side
    case '1,3': return { ...base, blend: { slot: SLOT_GREEN, corners: 0b0100, flip: false } };       // right diagonal, split 0-2
    case '3,3': return { ...base, blend: { slot: SLOT_GREEN, corners: 0b0100, flip: true } };        // right diagonal, split 1-3
    case '5,3': return { ...base, blend: { slot: SLOT_GREEN, corners: 0b0110, flip: false }, extra: { slot: SLOT_QUAD, corners: 0b1100, flip: false } };
    case '2,5': return { ...base, base: SLOT_QUAD, cliff: 1 };
    case '6,5': return { ...base, base: SLOT_GREEN, geomFlip: true };
    default: return base;
  }
}

export function stubCells(): Uint16Array {
  const out = new Uint16Array(CELLS * CELLS * 4);
  for (let y = 0; y < CELLS; y++) {
    for (let x = 0; x < CELLS; x++) {
      const row = CELLS - 1 - y; // cells.png rows run north to south
      out.set(encodeCell(cellAt(x, y)), (row * CELLS + x) * 4);
    }
  }
  return out;
}

function northFirst(southFirst: Uint8Array): Uint8Array {
  const out = new Uint8Array(southFirst.length);
  for (let r = 0; r < STUB_SAMPLES; r++) out.set(southFirst.subarray((STUB_SAMPLES - 1 - r) * STUB_SAMPLES, (STUB_SAMPLES - r) * STUB_SAMPLES), r * STUB_SAMPLES);
  return out;
}

export function stubWaterSettings(): WaterSettingsV0 {
  const set = { skyTexture: null, waterTexture: null, diffuse: [0.69, 0.69, 0.69, 1] as [number, number, number, number], transparentDiffuse: [0.6, 0.6, 0.6, 0.5] as [number, number, number, number], vertexColors: [], scrollPerMs: [0, 0] as [number, number], skyTexelsPerUnit: 0.8, repeatCount: 32 };
  return {
    schema: 'gen.water/0',
    sets: { morning: set, afternoon: set, evening: set, night: set },
    transparency: { minOpacity: 1, transparentDepth: 3, standingColor: [1, 1, 1], standingTexture: null, additive: false, radarColor: [0.55, 0.55, 1] },
  };
}

export function stubMapAndLook(): { map: MapV0; look: MapLookV0 } {
  const lighting = { terrain: STUB_LIGHTS, objects: STUB_LIGHTS };
  const map: MapV0 = {
    schema: 'gen.map/0', id: 'stub.map', label: 'Stub map',
    grid: { samplesX: STUB_SAMPLES, samplesY: STUB_SAMPLES, cellSize: 10, heightStep: 0.625, border: STUB_BORDER },
    heights: 'maps/stub/height.png', cliffs: 'maps/stub/cliffs.png', boundaries: [[8, 8]], weather: 'normal', players: [], teams: [],
    startPositions: [[40, 40, 0]], waypoints: [], objects: [],
    waterAreas: [{ name: 'pool', kind: 'standing', height: STUB_WATER_HEIGHT, riverStart: null, points: [[60, 0, STUB_WATER_HEIGHT], [80, 0, STUB_WATER_HEIGHT], [80, 20, STUB_WATER_HEIGHT], [60, 20, STUB_WATER_HEIGHT]] }],
    deferred: { roads: 0, bridges: 0, scorches: 0, lights: 0, unresolved: [], scriptsBytes: 0 }, unmapped: [],
  };
  const look: MapLookV0 = {
    schema: 'gen.map-look/0', id: 'stub.map', cells: 'maps/stub/cells.png',
    textures: [{ type: 'stub.Red', tilesAcross: 1 }, { type: 'stub.Green', tilesAcross: 1 }, { type: 'stub.Quad', tilesAcross: 1 }],
    cliffUvs: [{ slot: SLOT_QUAD, uv: [0.6, 0.4, 0.9, 0.4, 0.9, 0.1, 0.6, 0.1] }],
    timeOfDay: 'morning',
    lighting: { morning: lighting, afternoon: lighting, evening: lighting, night: lighting },
    shadowColor: null,
    water: { minOpacity: STUB_WATER_MIN_OPACITY, transparentDepth: STUB_WATER_D, color: null, texture: null, additive: null },
    playerColors: [], macroTexture: 'textures/stubmacro.png',
  };
  return { map, look };
}

export function buildStubMapInput(): TerrainInput {
  const { map, look } = stubMapAndLook();
  return {
    map, look,
    heights: northFirst(heightGrid()),
    cells: stubCells(),
    slotImages: [solid(RED), solid(GREEN), quadrants()],
    macroImage: solid([STUB_MACRO_LEVEL, STUB_MACRO_LEVEL, STUB_MACRO_LEVEL], 16),
    water: { settings: stubWaterSettings(), texture: solid(STUB_WATER_TEXTURE, 8) },
  };
}

// ── probes ───────────────────────────────────────────────────────────────────

export interface StubProbe {
  name: string;
  /** Cell (x, y) from the south-west corner of the grid including the border, and the point inside it (s east, t north). */
  cell: [number, number];
  st: [number, number];
  /** World position (x east, y north) in EA units. */
  world: [number, number];
  /** Expected sRGB bytes at that point, predicted by the reference code. */
  expected: [number, number, number];
}

type RGB = [number, number, number];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const f = (c: readonly number[]): RGB => [c[0]! / 255, c[1]! / 255, c[2]! / 255];

export function stubProbes(): StubProbe[] {
  const heights = heightGrid();
  const lighting = terrainLighting(STUB_LIGHTS);
  const colors = terrainVertexColors(heights, STUB_SAMPLES, STUB_SAMPLES, lighting);
  const vc = (i: number, j: number): RGB => [colors[(j * STUB_SAMPLES + i) * 4]!, colors[(j * STUB_SAMPLES + i) * 4 + 1]!, colors[(j * STUB_SAMPLES + i) * 4 + 2]!];
  const macro: RGB = [STUB_MACRO_LEVEL / 255, STUB_MACRO_LEVEL / 255, STUB_MACRO_LEVEL / 255];
  const red = f(RED);
  const green = f(GREEN);
  const probes: StubProbe[] = [];

  const add = (name: string, cell: [number, number], st: [number, number], texture: RGB, vertexColor: RGB): void => {
    const lit = mul(mul(texture, vertexColor), macro);
    probes.push({
      name, cell, st, world: [(cell[0] - STUB_BORDER + st[0]) * 10, (cell[1] - STUB_BORDER + st[1]) * 10],
      expected: [Math.round(lit[0] * 255), Math.round(lit[1] * 255), Math.round(lit[2] * 255)],
    });
  };
  const flatColor = vc(1, 1);

  add('red cell centre', [1, 1], [0.5, 0.5], red, flatColor);
  add('green cell centre', [3, 1], [0.5, 0.5], green, flatColor);
  // horizontal blend (corners 1,2): alpha = s
  add('horizontal blend at s=0.75', [5, 1], [0.75, 0.5], mix(red, green, blendAlpha(0.75, 0.5, 0b0110, false)), flatColor);
  // right diagonal, split 0-2: alpha = min(s, t) (a bilinear blend would give s*t)
  add('diagonal blend, split 0-2, at (0.75, 0.5)', [1, 3], [0.75, 0.5], mix(red, green, blendAlpha(0.75, 0.5, 0b0100, false)), flatColor);
  // right diagonal, split 1-3: alpha = max(0, s + t - 1)
  add('diagonal blend, split 1-3, at (0.6, 0.6)', [3, 3], [0.6, 0.6], mix(red, green, blendAlpha(0.6, 0.6, 0b0100, true)), flatColor);
  // three-way cell: base red, blend green by s, extra quadrant (cell x odd, y odd -> top right) by t
  {
    const s = 0.5, t = 0.75;
    const tex = mix(mix(red, green, blendAlpha(s, t, 0b0110, false)), f(QUAD.topRight), blendAlpha(s, t, 0b1100, false));
    add('three-way cell at (0.5, 0.75)', [5, 3], [s, t], tex, flatColor);
  }
  // cliff cell: positional UV would show the top-left quadrant (x even, y odd); the cliff UVs land in the top right
  add('cliff cell centre', [2, 5], [0.5, 0.5], f(QUAD.topRight), flatColor);
  // geometry flip: green lit by the vertex colours interpolated over the 1-3 split
  {
    const [c0, c1, c2, c3] = [vc(6, 5), vc(7, 5), vc(7, 6), vc(6, 6)];
    const s = 0.5, t = 0.5;
    const lit: RGB = [0, 1, 2].map((k) => interpolateCell(s, t, true, c0[k]!, c1[k]!, c2[k]!, c3[k]!)) as RGB;
    add('flipped-diagonal cell centre', [6, 5], [s, t], green, lit);
  }

  // water over the red cell (7,1): standing water at z=2, 2 units deep
  {
    const wl = stubWaterSettings();
    const rgb = waterColor(lighting, [wl.sets.morning.diffuse[0], wl.sets.morning.diffuse[1], wl.sets.morning.diffuse[2]], [1, 1, 1]);
    const waterRgb = mul(f(STUB_WATER_TEXTURE), f(rgb));
    const a = shoreOpacity(STUB_WATER_HEIGHT - 0, STUB_WATER_D, STUB_WATER_MIN_OPACITY)!;
    const under = mul(mul(red, flatColor), macro);
    const out = mix(under, waterRgb, a);
    probes.push({ name: 'water over red cell, depth 2', cell: [7, 1], st: [0.5, 0.5], world: [65, 5], expected: [Math.round(out[0] * 255), Math.round(out[1] * 255), Math.round(out[2] * 255)] });
  }
  return probes;
}

