// The 2050 supply dock's sign (ui/dockMark.ts): a pale crate on the radar and over the dock on the ground, while it has boxes left, told apart from the structures to capture (a hollow
// diamond, a disc). The App's own minimap pass runs on a stand-in host, as in armyKey.test.ts, once as the 2050 game and once as Zero Hour, which must see nothing new.
import { NullEngine, Scene } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/app';
import { DOCK_LOOK, StructureBadges, drawStructureBadge, type StructureBadgeEntry, type StructureBadgeLook } from '../src/render/garrisonBadge';
import { DOCK_INK, DOCK_LINE, isStockedDock } from '../src/ui/dockMark';
import { Minimap, type MinimapFrame } from '../src/ui/minimap';

/** A canvas that writes down what is drawn on it, a fill with its colour. */
class RecCtx {
  log: string[] = [];
  fillStyle = '';
  strokeStyle = '';
  lineWidth = 1;
  globalAlpha = 1;
  private n(a: readonly number[]): string { return a.map((v) => Number(v.toFixed(2))).join(','); }
  fillRect(...a: number[]): void { this.log.push(`rect ${this.n(a)} ${this.fillStyle}`); }
  fill(): void { this.log.push(`fill ${this.fillStyle}`); }
  stroke(): void { this.log.push(`stroke ${this.strokeStyle}`); }
  arc(...a: number[]): void { this.log.push(`arc ${this.n(a.slice(0, 3))}`); }
  roundRect(...a: number[]): void { this.log.push(`roundRect ${this.n(a)}`); }
  fillText(t: string, x: number, y: number): void { this.log.push(`text ${t} ${this.n([x, y])}`); }
  getImageData(): { data: Uint8ClampedArray } { return { data: new Uint8ClampedArray(4) }; }
  clearRect(): void {}
  strokeRect(): void {}
  drawImage(): void {}
  putImageData(): void {}
  beginPath(): void {}
  moveTo(): void {}
  lineTo(): void {}
  closePath(): void {}
  setLineDash(): void {}
  strokeText(): void {}
  save(): void {}
  restore(): void {}
  scale(): void {}
  translate(): void {}
  rotate(): void {}
  ellipse(): void {}
  rect(): void {}
}
class RecCanvas {
  width = 150; height = 150; readonly ctx = new RecCtx();
  getContext(): RecCtx { return this.ctx; }
  addEventListener(): void {}
  removeEventListener(): void {}
  getBoundingClientRect(): { width: number; height: number } { return { width: 150, height: 150 }; }
}

const g = globalThis as unknown as Record<string, unknown>;

type Mark = MinimapFrame['marks'][number];
const mark = (id: number, x: number, y: number, more: Partial<Mark> = {}): Mark => ({ id, owner: 0, x, y, relation: 'neutral', structure: true, ghost: false, ...more });
/** A 1500-square map on the 150-pixel radar: ten world units to a pixel, the radar's y up the map. */
function radar(over: Partial<MinimapFrame>): { log: string[]; m: Minimap } {
  const c = new RecCanvas();
  const m = new Minimap(c as unknown as HTMLCanvasElement, { onLook() {}, onOrder() {} });
  m.setMap(null, { width: 1500, height: 1500 });
  c.ctx.log = [];
  m.draw({ radarOn: true, marks: [], camera: [], pings: [], tick: 1, colorOf: () => '#cccccc', shroud: null, ...over }, 1);
  return { log: c.ctx.log, m };
}

describe('which structures are docks', () => {
  it('a supply source with boxes left; not a dry one, not a drop-off, not another structure', () => {
    const dock = { kinds: ['structure', 'supplySource'], supply: { role: 'stock' } };
    expect(isStockedDock(dock, 400)).toBe(true);
    expect(isStockedDock(dock, 1)).toBe(true);
    expect(isStockedDock(dock, 0)).toBe(false);
    expect(isStockedDock({ kinds: ['structure'], supply: { role: 'dropOff' } }, 400)).toBe(false);
    expect(isStockedDock({ kinds: ['structure', 'supplySource'] }, 400)).toBe(false);
    expect(isStockedDock(undefined, 400)).toBe(false);
  });
});

describe('the dock on the radar', () => {
  let savedDoc: unknown;
  beforeEach(() => { savedDoc = g['document']; g['document'] = { createElement: () => new RecCanvas() }; });
  afterEach(() => { g['document'] = savedDoc; });

  it('is a pale crate on a dark edge; an objective beside it is a hollow diamond with a pale ring and no square', () => {
    const { log, m } = radar({ marks: [mark(1, 500, 500), mark(2, 900, 500)], docks: new Set([1]), objectives: new Map([[2, 'solar']]) });
    expect([m.lastDocks, m.lastObjectives, m.lastMarks]).toEqual([1, 1, 2]);
    // the dock at (50, 100): its dark edge, its body, its lid's line, its tape
    const edge = log.indexOf('rect 44.5,94.5,11,11 #14171b');
    expect(log.slice(edge, edge + 4)).toEqual(['rect 44.5,94.5,11,11 #14171b', 'rect 45.75,95.75,8.5,8.5 #f2f1ec', 'rect 45.75,98.1,8.5,1.25 #14171b', 'rect 48.98,95.75,2.04,4.89 #14171b']);
    const objective = log.slice(edge + 4);
    expect(objective.filter((l) => l.startsWith('rect'))).toEqual([]);
    expect(objective).toContain('fill #14171b');
    expect(objective).toContain('stroke #eceae4');
  });

  it('lies under the unit marks, so the trucks working it still show', () => {
    const { log } = radar({ marks: [mark(3, 500, 500, { structure: false, relation: 'own', owner: 1 }), mark(1, 500, 500)], docks: new Set([1]), colorOf: () => '#ffc21f' });
    const crate = log.findIndex((l) => l.endsWith(DOCK_INK));
    const truck = log.findIndex((l) => l.endsWith('#ffc21f'));
    expect(crate).toBeGreaterThanOrEqual(0);
    expect(truck).toBeGreaterThan(crate);
  });

  it('a dry dock is the plain square it always was, and one under an enemy shield a plain dot', () => {
    const plain = radar({ marks: [mark(1, 500, 500)] });
    const dry = radar({ marks: [mark(1, 500, 500)], docks: new Set() });
    expect(dry.log).toEqual(plain.log);
    expect(dry.m.lastDocks).toBe(0);
    expect(dry.m.lastMarks).toBe(1);
    const hidden = radar({ marks: [mark(1, 500, 500, { obscured: true })], docks: new Set([1]) });
    expect(hidden.m.lastDocks).toBe(0);
    expect(hidden.m.lastMarks).toBe(1);
    expect(hidden.log.join()).not.toContain(DOCK_INK);
  });

  it('keeps the name of the first tip\'s ring off the crate it rings', () => {
    const ring = { id: 'tip-dock', x: 500, y: 500, r: 20, name: 'Supply dock' };
    const nameAt = (docks: Set<number>): number => Number(/^text .* [\d.]+,([\d.]+)$/.exec(radar({ marks: [mark(1, 500, 500)], docks, areas: [ring] }).log.find((l) => l.startsWith('text')) ?? '')?.[1]);
    expect(nameAt(new Set([1]))).toBe(94.5); // the crate's top edge
    expect(nameAt(new Set())).toBeGreaterThan(94.5);
  });
});

describe('the dock on the ground', () => {
  const drawn = (look: StructureBadgeLook): string[] => { const c = new RecCtx(); drawStructureBadge(c as unknown as CanvasRenderingContext2D, look); return c.log; };

  it('wears the radar\'s crate on a square plate, no disc and no ring; an objective wears a disc and no crate', () => {
    const dock = drawn(DOCK_LOOK);
    expect(dock[0]).toBe('roundRect 5,5,36,36,5');
    expect(dock.slice(2)).toEqual([`rect 10.5,10.5,25,25 ${DOCK_INK}`, `rect 10.5,17.95,25,2.6 ${DOCK_LINE}`, `rect 20,10.5,6,14.37 ${DOCK_LINE}`]);
    expect(dock.some((l) => l.startsWith('arc') || l.startsWith('stroke'))).toBe(false);
    for (const glyph of ['solar', 'factory', 'cannon', 'droneTower', 'house'] as const) {
      const other = drawn({ glyph, holder: null, claim: null });
      expect(other[0], glyph).toBe('arc 23,23,22');
      expect(other, glyph).not.toContain('roundRect 5,5,36,36,5');
    }
  });

  it('is one of the structure badges\' planes, dropped once the dock is dry', () => {
    class Tex {
      constructor(public width: number, public height: number) {}
      getContext(): unknown { return new Proxy({}, { get: (_t, k) => (k === 'canvas' ? this : () => undefined), set: () => true }); }
    }
    const saved = g['OffscreenCanvas'];
    g['OffscreenCanvas'] = Tex;
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const b = new StructureBadges(scene);
      b.sync([{ id: 1, x: 100, y: 200, z: 0, top: 60, look: DOCK_LOOK }]);
      expect(scene.meshes.map((m) => m.name)).toEqual(['structureBadge1']);
      b.sync([]);
      expect(scene.meshes).toEqual([]);
    } finally { scene.dispose(); engine.dispose(); g['OffscreenCanvas'] = saved; }
  });
});

describe('what the App hands the radar and the ground badges', () => {
  const CATALOG: Record<string, unknown> = {
    dock: { kinds: ['structure', 'supplySource'], supply: { role: 'stock' }, geometry: { height: 30 } },
    solar: { kinds: ['structure'], objective: { role: 'solar' }, geometry: { height: 50 } },
  };
  const obj = (id: number, template: string, more: Record<string, unknown> = {}) => ({ id, template, owner: 0, x: id * 100, y: 500, z: 7, supply: 0, dead: false, ghost: false, masked: false, contained: false, conditions: [], ...more });
  /** One pass of the App's own `drawMinimap`, as the 2050 game (`altSkins` there) or as Zero Hour (null). */
  function pass(game2050: boolean): { docks: number[]; badges: StructureBadgeEntry[] } {
    const frames: MinimapFrame[] = [];
    let badges: StructureBadgeEntry[] = [];
    const objects = [
      obj(1, 'dock', { supply: 400 }), obj(2, 'dock'), obj(3, 'solar'), obj(4, 'dock', { supply: 120, ghost: true }), obj(5, 'dock', { supply: 400, dead: true }), obj(6, 'dock', { supply: 400, masked: true }),
    ];
    const store = { cur: new Map(objects.map((o) => [o.id, o])), players: [{ radar: true }, { radar: true }], shroud: null, shroudRev: 1, tick: 9 };
    const h = Object.assign(Object.create(App.prototype) as object, {
      skirmishLive: true, altSkins: game2050 ? {} : null, mapSize: { width: 1500, height: 1500 }, pings: [], coachMarks: null, meshPlan: null,
      colorOf: () => '#cccccc', colorOptions: { relations: false }, relation: () => 'neutral',
      gs: { width: 1200, height: 600, groundAt: () => null }, missionAreas: { areas: [] }, units: { baseOf: () => undefined },
      client: { store, catalog: { get: (t: string) => CATALOG[t] }, shields: null, mesh: null, claims: new Map() },
      minimap: { draw: (f: MinimapFrame) => { frames.push(f); } }, structureBadges: { sync: (l: StructureBadgeEntry[]) => { badges = l; } },
    });
    (App.prototype as unknown as { drawMinimap(this: unknown): void }).drawMinimap.call(h);
    expect(frames).toHaveLength(1);
    return { docks: [...(frames[0]?.docks ?? [])], badges };
  }

  it('2050: every dock with boxes left is a crate and wears the dock badge, one remembered under the fog too; a dry or dead one is neither', () => {
    const { docks, badges } = pass(true);
    expect(docks).toEqual([1, 4, 6]);
    expect(badges.map((b) => [b.id, b.look.glyph])).toEqual([[1, 'dock'], [4, 'dock'], [3, 'solar']]);
    expect(badges[0]).toMatchObject({ x: 100, y: 500, z: 7 });
    expect(badges[0]?.top).toBeGreaterThan(30);
  });

  it('Zero Hour: no crate and no badge, though its docks carry the same facts', () => {
    expect(pass(false)).toEqual({ docks: [], badges: [] });
  });
});
