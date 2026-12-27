// A map's picture for the setup and load screens (WP-4F): the playable area as relief, coloured by height on a temperate ramp and shaded by slope under a light from the north-west,
// with standing water and rivers laid over; then (drawPreview) the start positions as numbered badges in the colour of the player on each, and the supply sites. Built from a compiled
// map alone (`GeneratedMapResult.map` and `.heights`), so a core map, a saved one and a generated one look alike. `previewPixels` is pure; `drawPreview` paints a canvas.
import { seasonOf, type MapSeasonV0, type MapV0, type MapV3 } from '@threat-command/packs';
import { markCanvas } from '../../flight/canvasRegistry';

export interface PreviewSource {
  map: Pick<MapV0, 'grid' | 'boundaries' | 'waterAreas' | 'startPositions' | 'objects'> & { roads?: MapV3['roads']; bridges?: MapV3['bridges']; meta?: { season?: MapSeasonV0 } };
  /** samplesX * samplesY height bytes, north first. */
  heights: Uint8Array;
  /** samplesX * samplesY cliff bytes, north first (255 = cliff): what the compiler made, so the picture shows the walls a unit cannot climb. */
  cliffs?: Uint8Array;
  /** Radius of a base's flat start area, world units: drawn as a soft disc under the start badge. */
  startRadius?: number;
}

export interface PreviewImage {
  width: number;
  height: number;
  /** RGBA8, row 0 = north. */
  data: Uint8ClampedArray;
  /** World units of the playable area. */
  world: { width: number; height: number };
}

type Rgb = readonly [number, number, number];

/** The height ramp (0..1 of the map's own height range): low meadow, grass, dry upland, bare rock. */
export const RAMP: readonly (readonly [number, Rgb])[] = [[0, [62, 80, 54]], [0.35, [92, 108, 70]], [0.7, [138, 132, 102]], [1, [176, 168, 146]]];
export const WATER: Rgb = [38, 98, 150];
export const ROAD: Rgb = [226, 208, 160];
/** A paved street in the preview (generator 1.5.0): lighter than a gravel track, so it reads against the ground and the tracks. */
export const STREET: Rgb = [244, 240, 228];
export const BRIDGE: Rgb = [250, 250, 250];
export const CLIFF: Rgb = [58, 46, 38];
export const FOREST: Rgb = [28, 74, 36];
export const VILLAGE: Rgb = [214, 120, 62];
export const ROCK: Rgb = [118, 116, 112];

/** What a prop is for the picture: forests and bushes, village buildings, rocks; cars, fences and the rest do not show. */
export type PropKind = 'tree' | 'village' | 'rock';
export function propKindOf(id: string): PropKind | null {
  if (/Tree|Bush/.test(id)) return 'tree';
  if (/Civ|House|Cottage|Farmhouse|Ranch|Barn|Shed|Shop|Hut/.test(id)) return 'village';
  if (/Rock|Boulder/.test(id)) return 'rock';
  return null;
}

/** What a season paints the picture with: the ground's ramp, the water, the roads, the trees and the ring of a start's flat area. */
interface PreviewInks { ramp: readonly (readonly [number, Rgb])[]; water: Rgb; cliff: Rgb; road: Rgb; street: Rgb; bridge: Rgb; forest: Rgb; rock: Rgb; ring: Rgb }
const SUMMER_INKS: PreviewInks = { ramp: RAMP, water: WATER, cliff: CLIFF, road: ROAD, street: STREET, bridge: BRIDGE, forest: FOREST, rock: ROCK, ring: [255, 255, 255] };
/** Snow is light, so in winter everything that lies on it is dark, the roads and the ring too; in autumn the ground is straw and the trees rust. */
export const PREVIEW_INKS: Readonly<Record<MapSeasonV0, PreviewInks>> = {
  summer: SUMMER_INKS,
  autumn: { ...SUMMER_INKS, ramp: [[0, [104, 84, 40]], [0.35, [142, 112, 52]], [0.7, [160, 134, 88]], [1, [182, 166, 138]]], water: [46, 90, 118], forest: [146, 52, 20] },
  winter: {
    ...SUMMER_INKS, ramp: [[0, [178, 190, 206]], [0.35, [196, 206, 219]], [0.7, [212, 220, 230]], [1, [228, 233, 240]]], water: [34, 66, 92], cliff: [62, 64, 72],
    road: [112, 98, 82], street: [66, 68, 76], bridge: [236, 240, 246], forest: [84, 92, 98], rock: [104, 106, 112], ring: [40, 52, 70],
  },
};

export function rampAt(t: number, ramp: PreviewInks['ramp'] = RAMP): Rgb {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < ramp.length; i++) {
    const [b, cb] = ramp[i] as readonly [number, Rgb];
    const [a, ca] = ramp[i - 1] as readonly [number, Rgb];
    if (x <= b) {
      const k = (x - a) / (b - a || 1);
      return [ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k];
    }
  }
  return (ramp[ramp.length - 1] as readonly [number, Rgb])[1];
}

function inside(poly: readonly (readonly number[])[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as readonly number[];
    const b = poly[j] as readonly number[];
    const ay = a[1] as number; const by = b[1] as number; const ax = a[0] as number; const bx = b[0] as number;
    if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) c = !c;
  }
  return c;
}

/** The picture at most `size` pixels on its longer side. */
export function previewPixels(src: PreviewSource, size: number): PreviewImage {
  const { map, heights } = src;
  const { samplesX, samplesY, border } = map.grid;
  const ink = PREVIEW_INKS[seasonOf(map.meta?.season)];
  const playW = (map.boundaries[0]?.[0] ?? samplesX - 1 - 2 * border) * 10;
  const playH = (map.boundaries[0]?.[1] ?? samplesY - 1 - 2 * border) * 10;
  const scale = size / Math.max(playW, playH);
  const w = Math.max(1, Math.round(playW * scale));
  const h = Math.max(1, Math.round(playH * scale));
  const hAt = (i: number, j: number): number => {
    const ci = Math.max(0, Math.min(samplesX - 1, i));
    const cj = Math.max(0, Math.min(samplesY - 1, j));
    return (heights[(samplesY - 1 - cj) * samplesX + ci] as number) ?? 0;
  };
  let lo = 255;
  let hi = 0;
  for (let j = border; j < samplesY - border; j++) for (let i = border; i < samplesX - border; i++) { const v = hAt(i, j); if (v < lo) lo = v; if (v > hi) hi = v; }
  const range = Math.max(1, hi - lo);
  const out = new Uint8ClampedArray(w * h * 4);
  const step = map.grid.heightStep;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const x = ((px + 0.5) / w) * playW;
      const y = ((h - py - 0.5) / h) * playH;
      const fi = border + x / 10;
      const fj = border + y / 10;
      const ci = Math.floor(fi);
      const cj = Math.floor(fj);
      const ground = hAt(ci, cj);
      const base = rampAt((ground - lo) / range, ink.ramp);
      const dx = hAt(ci + 1, cj) - hAt(ci - 1, cj);
      const dy = hAt(ci, cj + 1) - hAt(ci, cj - 1);
      // ground rising to the east faces the west and catches the north-west light; ground rising to the north faces away from it
      const shade = Math.max(0.5, Math.min(1.5, 1 + (dx - dy) * 0.05));
      let r = base[0] * shade; let g = base[1] * shade; let b = base[2] * shade;
      for (const a of map.waterAreas) {
        const wet = a.kind === 'river' ? inside(a.points, x, y) : ground * step < a.height && inside(a.points, x, y);
        if (wet) { r = r * 0.15 + ink.water[0] * 0.85; g = g * 0.15 + ink.water[1] * 0.85; b = b * 0.15 + ink.water[2] * 0.85; break; }
      }
      const o = (py * w + px) * 4;
      out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }
  // cliffs: the cells a unit cannot climb, darkened (north-first samples, one per height sample)
  if (src.cliffs !== undefined) {
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const ci = Math.floor(border + (((px + 0.5) / w) * playW) / 10);
        const cj = Math.floor(border + (((h - py - 0.5) / h) * playH) / 10);
        if ((src.cliffs[(samplesY - 1 - cj) * samplesX + ci] as number) === 255) blend(out, (py * w + px) * 4, ink.cliff, 0.8);
      }
    }
  }
  const toPx = (x: number, y: number): [number, number] => [(x / playW) * w, h - (y / playH) * h];
  // props: forests and bushes as green, village buildings as orange squares, rocks as grey
  const dot = (x: number, y: number, c: Rgb, a: number, r: number): void => {
    const [cx, cy] = toPx(x, y);
    for (let yy = Math.floor(cy - r); yy <= Math.ceil(cy + r); yy++) for (let xx = Math.floor(cx - r); xx <= Math.ceil(cx + r); xx++) {
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 > (r + 0.5) ** 2) continue;
      blend(out, (yy * w + xx) * 4, c, a);
    }
  };
  const dotR = Math.max(0.8, w / 260);
  for (const o of map.objects) {
    const k = propKindOf(o.object);
    if (k === 'tree') dot(o.position[0], o.position[1], ink.forest, 0.55, dotR);
    else if (k === 'rock') dot(o.position[0], o.position[1], ink.rock, 0.7, dotR * 0.8);
  }
  // water over the forest edge, then roads and bridges on top of everything but the badges
  const line = (ax: number, ay: number, bx: number, by: number, c: Rgb, a: number, r: number): void => {
    const [x0, y0] = toPx(ax, ay);
    const [x1, y1] = toPx(bx, by);
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= n; i++) dotPx(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c, a, r);
  };
  const dotPx = (cx: number, cy: number, c: Rgb, a: number, r: number): void => {
    for (let yy = Math.floor(cy - r); yy <= Math.ceil(cy + r); yy++) for (let xx = Math.floor(cx - r); xx <= Math.ceil(cx + r); xx++) {
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || (xx + 0.5 - cx) ** 2 + (yy + 0.5 - cy) ** 2 > (r + 0.35) ** 2) continue;
      blend(out, (yy * w + xx) * 4, c, a);
    }
  };
  // generator 1.5.0 draws two kinds of road: gravel tracks (the lane roads, farm roads and forest tracks) and paved streets (settlements and the connectors to them). The tracks go down
  // first, narrower and tan; the streets over them, a little wider and lighter, so a town reads as a grid and a track as a line through the country.
  const paved = (t: string): boolean => /asphalt|paved|street/i.test(t);
  for (const r of map.roads ?? []) if (!paved(r.type)) line(r.from[0], r.from[1], r.to[0], r.to[1], ink.road, 0.95, Math.max(1, w / 260));
  for (const r of map.roads ?? []) if (paved(r.type)) line(r.from[0], r.from[1], r.to[0], r.to[1], ink.street, 1, Math.max(1.2, w / 200));
  for (const b of map.bridges ?? []) line(b.from[0], b.from[1], b.to[0], b.to[1], ink.bridge, 1, Math.max(1.6, w / 170));
  for (const o of map.objects) if (propKindOf(o.object) === 'village') dot(o.position[0], o.position[1], VILLAGE, 1, dotR * 1.5);
  // a start's flat area: a soft ring
  if (src.startRadius !== undefined) {
    for (const p of map.startPositions) {
      const [cx, cy] = toPx(p[0], p[1]);
      const rr = (src.startRadius / playW) * w;
      for (let yy = Math.floor(cy - rr - 2); yy <= Math.ceil(cy + rr + 2); yy++) for (let xx = Math.floor(cx - rr - 2); xx <= Math.ceil(cx + rr + 2); xx++) {
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const d = Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy);
        if (d <= rr) blend(out, (yy * w + xx) * 4, ink.ring, 0.1);
        if (Math.abs(d - rr) < 0.9) blend(out, (yy * w + xx) * 4, ink.ring, 0.55);
      }
    }
  }
  return { width: w, height: h, data: out, world: { width: playW, height: playH } };
}

function blend(out: Uint8ClampedArray, o: number, c: Rgb, a: number): void {
  out[o] = (out[o] as number) * (1 - a) + c[0] * a;
  out[o + 1] = (out[o + 1] as number) * (1 - a) + c[1] * a;
  out[o + 2] = (out[o + 2] as number) * (1 - a) + c[2] * a;
}

/** Where a world point falls on a canvas `cw` x `ch` that shows the picture fitted and centred; also the fit's offset and scale. */
export function fitOf(img: Pick<PreviewImage, 'width' | 'height' | 'world'>, cw: number, ch: number): { ox: number; oy: number; dw: number; dh: number; at(x: number, y: number): [number, number] } {
  const k = Math.min(cw / img.width, ch / img.height);
  const dw = img.width * k;
  const dh = img.height * k;
  const ox = (cw - dw) / 2;
  const oy = (ch - dh) / 2;
  return { ox, oy, dw, dh, at: (x, y) => [ox + (x / img.world.width) * dw, oy + dh - (y / img.world.height) * dh] };
}

export interface StartMark { color: string | null; label: string }

/** The start (1-based) whose marker a point on the canvas falls on (a canvas `cw` x `ch` showing the picture fitted), or null; `reach` is the marker's radius in canvas units. */
export function startAt(img: Pick<PreviewImage, 'width' | 'height' | 'world'>, cw: number, ch: number, starts: readonly (readonly number[])[], px: number, py: number, reach: number): number | null {
  const f = fitOf(img, cw, ch);
  let best: { i: number; d: number } | null = null;
  starts.forEach((p, i) => {
    const [x, y] = f.at(p[0] as number, p[1] as number);
    const d = Math.hypot(px - x, py - y);
    if (d <= reach && (best === null || d < best.d)) best = { i, d };
  });
  return best === null ? null : (best as { i: number }).i + 1;
}

/** The supply sites of a map: objects whose id is one of `supplyIds`. */
export const suppliesOf = (map: Pick<MapV0, 'objects'>, supplyIds: ReadonlySet<string>): [number, number][] =>
  map.objects.filter((o) => supplyIds.has(o.object)).map((o) => [o.position[0], o.position[1]]);

/**
 * How many objectives (the capturable structures: ways to win, Domination) a map holds: placements whose template is one of the palette's `objectives`. 0 for a palette that names
 * none, so such a map never offers Domination.
 */
export function objectiveCountOf(map: Pick<MapV0, 'objects'>, palette: { readonly objectives?: Readonly<Record<string, string>> }): number {
  const ids = new Set<string>(Object.values(palette.objectives ?? {}));
  return ids.size === 0 ? 0 : map.objects.filter((o) => ids.has(o.object)).length;
}

const cssVar = (name: string, fallback: string): string => {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback; } catch { return fallback; }
};

/** Paints the preview into `canvas` (sized by CSS, drawn at the device pixel ratio; `fixed` sets the size in pixels instead, for a canvas that is not on the page): the relief, the supply sites, and a badge per start (`marks[i]` for start i + 1). */
export function drawPreview(canvas: HTMLCanvasElement, img: PreviewImage, starts: readonly [number, number, ...number[]][], supplies: readonly [number, number][], marks: readonly StartMark[], fixed?: { width: number; height: number }): void {
  const dpr = fixed === undefined ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const cw = fixed?.width ?? Math.max(1, Math.round(canvas.clientWidth * dpr));
  const ch = fixed?.height ?? Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;
  const g = canvas.getContext('2d');
  if (g === null) return;
  g.clearRect(0, 0, cw, ch);
  const off = markCanvas(document.createElement('canvas'), 'map-preview');
  off.width = img.width; off.height = img.height;
  off.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const f = fitOf(img, cw, ch);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(off, f.ox, f.oy, f.dw, f.dh);
  g.strokeStyle = 'rgba(255,255,255,0.14)';
  g.lineWidth = Math.max(1, dpr);
  g.strokeRect(f.ox + 0.5, f.oy + 0.5, f.dw - 1, f.dh - 1);
  const supply = cssVar('--ed-3d-supply', '#f0b43c');
  const d = Math.max(3, Math.min(cw, ch) * 0.012);
  for (const [x, y] of supplies) {
    const [cx, cy] = f.at(x, y);
    g.beginPath();
    g.moveTo(cx, cy - d); g.lineTo(cx + d, cy); g.lineTo(cx, cy + d); g.lineTo(cx - d, cy); g.closePath();
    g.fillStyle = supply; g.fill();
    g.lineWidth = Math.max(1, dpr); g.strokeStyle = 'rgba(0,0,0,0.6)'; g.stroke();
  }
  const r = Math.max(8, Math.min(cw, ch) * 0.034);
  const font = cssVar('--sh-font-display', 'sans-serif');
  starts.forEach((p, i) => {
    const [cx, cy] = f.at(p[0], p[1]);
    const mark = marks[i] ?? { color: null, label: String(i + 1) };
    g.beginPath(); g.arc(cx, cy, r + Math.max(2, dpr * 2), 0, Math.PI * 2); g.fillStyle = 'rgba(8,10,12,0.78)'; g.fill();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
    if (mark.color !== null) { g.fillStyle = mark.color; g.fill(); } else { g.lineWidth = Math.max(1.5, dpr * 1.5); g.strokeStyle = 'rgba(236,239,242,0.55)'; g.stroke(); }
    g.fillStyle = mark.color !== null ? '#ffffff' : 'rgba(236,239,242,0.8)';
    g.font = `700 ${Math.round(r * 1.25)}px ${font}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = mark.color !== null ? 3 * dpr : 0;
    g.fillText(mark.label, cx, cy + r * 0.1);
    g.shadowBlur = 0;
  });
}
