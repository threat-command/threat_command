// Owner: WP-C (World look, UI importer, music and audio links). Scorch marks as terrain-hugging geometry, a port of `BaseHeightMapRenderObjClass::updateScorches` (BaseHeightMap.cpp 1913-2043).
// Pure: no Babylon. A mark is a patch of the terrain's own grid (a vertex per 10-unit cell corner within the radius) lifted by MAP_HEIGHT_SCALE / 10 = 0.0625, textured with one of the nine
// marks of `EXScorch01` (a 3 x 3 sheet, the marks spaced 1.5 mark-widths apart, `SCORCH_PER_ROW` = 3): u = (col * 1.5 + 0.5 + (x - cx) / (2 r)) / 4, v likewise with the row.
import type { ScorchKind } from '../look/contracts';

export const CELL = 10;
export const SCORCH_PER_ROW = 3;
/** `MAX_SCORCH_MARKS`: the oldest mark goes when a new one would be the 501st. */
export const MAX_SCORCH_MARKS = 500;
/** `amtToFloat = MAP_HEIGHT_SCALE / 10`. */
export const SCORCH_LIFT = 0.0625;

/** The index of a scorch kind in the texture sheet (`Scorches`: SCORCH_1..SCORCH_4 are 0..3, SHADOW_SCORCH is 4). `random` is resolved by the caller (`GameClientRandomValue(SCORCH_1, SCORCH_4)`). */
export function scorchSlot(kind: Exclude<ScorchKind, 'random'>): number {
  switch (kind) {
    case 'scorch1': return 0;
    case 'scorch2': return 1;
    case 'scorch3': return 2;
    case 'scorch4': return 3;
    case 'shadowScorch': return 4;
  }
}

/** `born` is the clock reading (seconds) a mark was made at; a layer that fades its marks sets it (EA's marks never fade, so it is absent for them). */
export interface ScorchMark { x: number; y: number; radius: number; slot: number; born?: number }

/**
 * Adds a mark to the list the way `addScorch` does: a near duplicate (within radius / 4 in x, y and radius, same slot) is dropped, and the oldest goes at the cap (`max`, EA's 500 unless the
 * skin's scorch style says fewer). Returns whether it was added.
 */
export function addScorchMark(marks: ScorchMark[], m: ScorchMark, max = MAX_SCORCH_MARKS): boolean {
  const limit = m.radius / 4;
  for (const o of marks) {
    if (Math.abs(m.x - o.x) < limit && Math.abs(m.y - o.y) < limit && Math.abs(m.radius - o.radius) < limit && o.slot === m.slot) return false;
  }
  while (marks.length >= Math.max(1, max)) marks.shift();
  marks.push(m);
  return true;
}

/**
 * How a skin wants its scorch marks drawn, from its `scorch.json` (`gen.scorch/0`). A skin without the file (the Zero Hour import) gets EA's behaviour: alpha blended marks that never fade,
 * 500 at most. The engine-generic pack ships a style because its marks are soft ash that darkens the ground (`multiply`) and clears after a while, so a long battle does not fill with holes.
 */
export interface ScorchStyle {
  /** `alpha` paints the sheet's colour over the ground; `multiply` darkens the ground by the sheet (the ground's own colour shows through, tinted by the ash). */
  blend: 'alpha' | 'multiply';
  /** Seconds a mark stays at full strength, then seconds it takes to fade away. 0 for both means it never fades. */
  holdSeconds: number;
  fadeSeconds: number;
  maxMarks: number;
}

/** EA's behaviour: what a skin with no `scorch.json` gets. */
export const EA_SCORCH_STYLE: ScorchStyle = { blend: 'alpha', holdSeconds: 0, fadeSeconds: 0, maxMarks: MAX_SCORCH_MARKS };

/** The style a `scorch.json` document says, or EA's when it is absent or not a style (field by field: a bad number is ignored). */
export function parseScorchStyle(doc: unknown): ScorchStyle {
  if (typeof doc !== 'object' || doc === null || (doc as { schema?: unknown }).schema !== 'gen.scorch/0') return EA_SCORCH_STYLE;
  const d = doc as Record<string, unknown>;
  const num = (v: unknown, dflt: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt);
  return {
    blend: d.blend === 'multiply' ? 'multiply' : 'alpha',
    holdSeconds: num(d.holdSeconds, 0, 0, 3600),
    fadeSeconds: num(d.fadeSeconds, 0, 0, 3600),
    maxMarks: Math.round(num(d.maxMarks, MAX_SCORCH_MARKS, 1, MAX_SCORCH_MARKS)),
  };
}

/** The strength of a mark `age` seconds old, 1 down to 0: full for the hold time, then a straight fade; a style with no fade time never fades. */
export function scorchFade(age: number, style: ScorchStyle): number {
  if (style.fadeSeconds <= 0 && style.holdSeconds <= 0) return 1;
  if (age <= style.holdSeconds) return 1;
  if (style.fadeSeconds <= 0) return 0;
  return Math.max(0, 1 - (age - style.holdSeconds) / style.fadeSeconds);
}

/** A mark that has faded away completely and is dropped. */
export const scorchGone = (age: number, style: ScorchStyle): boolean => (style.fadeSeconds > 0 || style.holdSeconds > 0) && scorchFade(age, style) <= 0;

export interface ScorchMesh { positions: number[]; uvs: number[]; indices: number[] }

/**
 * The patch of one mark. `heightAt` is the terrain height (sim units) under a sim point; `flip` says whether the cell's diagonal runs the other way (the terrain's own split).
 * Marks outside `bounds` ([minX, minY, maxX, maxY] in cell corners) are clipped to it.
 */
export function scorchPatch(m: ScorchMark, heightAt: (x: number, y: number) => number, bounds: [number, number, number, number], flip: (cx: number, cy: number) => boolean = () => false): ScorchMesh {
  const out: ScorchMesh = { positions: [], uvs: [], indices: [] };
  const minX = Math.max(Math.floor((m.x - m.radius) / CELL), bounds[0]);
  const minY = Math.max(Math.floor((m.y - m.radius) / CELL), bounds[1]);
  const maxX = Math.min(Math.ceil((m.x + m.radius) / CELL) + 1, bounds[2]);
  const maxY = Math.min(Math.ceil((m.y + m.radius) / CELL) + 1, bounds[3]);
  const col = m.slot % SCORCH_PER_ROW;
  const row = Math.floor(m.slot / SCORCH_PER_ROW);
  for (let j = minY; j < maxY; j++) {
    for (let i = minX; i < maxX; i++) {
      const x = i * CELL;
      const y = j * CELL;
      out.positions.push(x, y, heightAt(x, y) + SCORCH_LIFT);
      out.uvs.push((col * 1.5 + 0.5 + (x - m.x) / (2 * m.radius)) / (SCORCH_PER_ROW + 1), (row * 1.5 + 0.5 + (y - m.y) / (2 * m.radius)) / (SCORCH_PER_ROW + 1));
    }
  }
  const w = maxX - minX;
  for (let j = 0; j < maxY - minY - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      if (flip(i + minX, j + minY)) out.indices.push(a + 1, a + w, a, a + 1, a + 1 + w, a + w);
      else out.indices.push(a, a + 1 + w, a + w, a, a + 1, a + 1 + w);
    }
  }
  return out;
}

/** Where one mark's vertices are in the layer's single mesh: from `first`, `count` of them, four colour floats each (the fourth is the strength). */
export interface ScorchSpan { mark: ScorchMark; first: number; count: number }

/**
 * One fade update of the layer's colour buffer at clock reading `now`: every mark's vertices get its strength, and the marks that have faded away are returned (the layer drops them and rebuilds).
 * `changed` says whether any strength moved, i.e. whether the buffer must be uploaded again.
 */
export function stepScorchFades(spans: readonly ScorchSpan[], colors: Float32Array, now: number, style: ScorchStyle): { gone: ScorchMark[]; changed: boolean } {
  const gone: ScorchMark[] = [];
  let changed = false;
  for (const l of spans) {
    const age = now - (l.mark.born ?? now);
    if (scorchGone(age, style)) { gone.push(l.mark); continue; }
    const a = Math.fround(scorchFade(age, style)); // the buffer holds float32: compare like with like or every step looks changed
    if (colors[l.first * 4 + 3] !== a) {
      for (let v = 0; v < l.count; v++) colors[(l.first + v) * 4 + 3] = a;
      changed = true;
    }
  }
  return { gone, changed };
}
