// Argent's Mesh on the minimap (docs/components/mesh.md; the layer is packages/client/src/ui/meshModel.ts `meshMinimapLayer`): the joined cover as one cyan wash, filled once so
// overlaps do not darken, an outline round the union over a dark halo, brighter while a node is in hand, and all of it under the unit marks. No DOM: a fake canvas that records
// what is drawn.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MINIMAP_MESH, Minimap, type MinimapFrame } from '../src/ui/minimap';
import { MESH_CYAN } from '@threat-command/client/ui/meshModel';

type Op = { op: string; style?: string; alpha?: number; width?: number; args?: number[] };

class RecordingCtx {
  readonly ops: Op[] = [];
  fillStyle = '';
  strokeStyle = '';
  lineWidth = 1;
  globalAlpha = 1;
  imageSmoothingEnabled = true;
  private rec(op: string, args?: number[], kind?: 'fill' | 'stroke'): void {
    this.ops.push({ op, ...(args === undefined ? {} : { args }), ...(kind === 'fill' ? { style: this.fillStyle, alpha: this.globalAlpha } : {}), ...(kind === 'stroke' ? { style: this.strokeStyle, alpha: this.globalAlpha, width: this.lineWidth } : {}) });
  }
  clearRect(): void { this.rec('clearRect'); }
  fillRect(...a: number[]): void { this.rec('fillRect', a, 'fill'); }
  strokeRect(): void { this.rec('strokeRect'); }
  drawImage(): void { this.rec('drawImage'); }
  putImageData(): void {}
  getImageData(): { data: Uint8ClampedArray } { return { data: new Uint8ClampedArray(4) }; }
  beginPath(): void { this.rec('beginPath'); }
  arc(...a: number[]): void { this.rec('arc', a); }
  moveTo(): void { this.rec('moveTo'); }
  lineTo(): void { this.rec('lineTo'); }
  closePath(): void {}
  fill(): void { this.rec('fill', undefined, 'fill'); }
  stroke(): void { this.rec('stroke', undefined, 'stroke'); }
  setLineDash(): void {}
}
class FakeCanvas {
  width = 150; height = 150;
  /** The radar as laid out, CSS pixels (0: not laid out). */
  shownWidth = 0;
  readonly ctx = new RecordingCtx();
  getBoundingClientRect(): { width: number } { return { width: this.shownWidth }; }
  getContext(): RecordingCtx { return this.ctx; }
  addEventListener(): void {}
  removeEventListener(): void {}
}

const g = globalThis as unknown as Record<string, unknown>;
let savedDoc: unknown;
beforeEach(() => { savedDoc = g['document']; g['document'] = { createElement: () => new FakeCanvas() }; });
afterEach(() => { g['document'] = savedDoc; });

// a 2400 x 2400 map on the 150-pixel radar: 1 world unit is 1/16 of a pixel, so a 250 node is a 15.6-pixel circle
const frame = (over: Partial<MinimapFrame> = {}): MinimapFrame => ({
  radarOn: true, marks: [{ id: 9, owner: 1, x: 700, y: 500, relation: 'own', structure: false, ghost: false }], shroud: null, camera: [], pings: [], tick: 1, colorOf: () => '#3366ff', ...over,
});
const two = { strength: 'faint' as const, cover: [{ x: 600, y: 500, r: 250 }, { x: 900, y: 500, r: 250 }] };

function drawn(f: MinimapFrame, size?: { canvas: number; shown: number }): { ops: Op[]; m: Minimap } {
  const canvas = new FakeCanvas();
  if (size !== undefined) { canvas.width = size.canvas; canvas.height = size.canvas; canvas.shownWidth = size.shown; }
  const m = new Minimap(canvas as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
  m.setMap(null, { width: 2400, height: 2400 });
  m.draw(f, 1);
  return { ops: canvas.ctx.ops, m };
}

describe('the Mesh on the minimap', () => {
  it('one cyan wash over the joined circles, filled once, then the outline over a dark halo, all before the unit marks', () => {
    const { ops, m } = drawn(frame({ mesh: two }));
    const wash = ops.filter((o) => o.op === 'fill' && o.style === MESH_CYAN);
    expect(wash).toEqual([{ op: 'fill', style: MESH_CYAN, alpha: MINIMAP_MESH.washFaint }]);
    // both circles go into the one path the wash fills, at the radar's scale
    const arcs = ops.filter((o) => o.op === 'arc').map((o) => (o.args as number[]).slice(0, 3).map((v) => Math.round(v * 10) / 10));
    expect(arcs).toEqual([[600 / 16, 150 - 500 / 16, 15.6], [900 / 16, 150 - 500 / 16, 15.6]].map((a) => a.map((v) => Math.round(v * 10) / 10)));
    const strokes = ops.filter((o) => o.op === 'stroke');
    expect(strokes.map((s) => s.style)).toEqual([MINIMAP_MESH.halo, MESH_CYAN]);
    expect((strokes[0] as Op).width).toBeGreaterThan((strokes[1] as Op).width as number);
    const washAt = ops.indexOf(wash[0] as Op);
    const markAt = ops.findIndex((o) => o.op === 'fillRect' && o.style === '#3366ff');
    expect(markAt).toBeGreaterThan(ops.indexOf(strokes[1] as Op));
    expect(markAt).toBeGreaterThan(washAt);
    // two overlapping circles: two runs of outline, one per circle's outer edge
    expect(m.lastMesh).toEqual({ cover: 2, edge: 2, strength: 'faint' });
  });

  it('brighter while a node is in hand', () => {
    const { ops, m } = drawn(frame({ mesh: { ...two, strength: 'full' } }));
    expect(ops.find((o) => o.op === 'fill' && o.style === MESH_CYAN)?.alpha).toBe(MINIMAP_MESH.washFull);
    expect(ops.filter((o) => o.op === 'stroke' && o.style === MESH_CYAN).map((o) => o.alpha)).toEqual([MINIMAP_MESH.lineFull]);
    expect(MINIMAP_MESH.washFull).toBeGreaterThan(MINIMAP_MESH.washFaint);
    expect(m.lastMesh?.strength).toBe('full');
  });

  it('keeps its outline a pixel and a quarter wide on screen, though the 2050 radar draws at 384 pixels and shows at about 140', () => {
    const { ops } = drawn(frame({ mesh: two }), { canvas: 384, shown: 128 });
    const [halo, line] = ops.filter((o) => o.op === 'stroke');
    expect(line?.width).toBeCloseTo(MINIMAP_MESH.linePx * 3, 9);
    expect(halo?.width).toBeCloseTo(MINIMAP_MESH.haloPx * 3, 9);
    // not laid out (or shown larger than drawn): canvas pixels as they are
    const flat = drawn(frame({ mesh: two })).ops.filter((o) => o.op === 'stroke');
    expect(flat.map((o) => o.width)).toEqual([MINIMAP_MESH.haloPx, MINIMAP_MESH.linePx]);
  });

  it('nothing for a side with no Mesh, or with the radar off', () => {
    const none = drawn(frame({ mesh: null }));
    expect(none.ops.some((o) => o.style === MESH_CYAN)).toBe(false);
    expect(none.m.lastMesh).toBeNull();
    const off = drawn(frame({ radarOn: false, mesh: two }));
    expect(off.ops.some((o) => o.style === MESH_CYAN)).toBe(false);
    expect(off.m.lastMesh).toBeNull();
  });
});
