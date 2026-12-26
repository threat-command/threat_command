import { describe, expect, it } from 'vitest';
import { Selection, floodOutline, pick, pickAll, pickInRect } from '../../src/editor';
import { cloneFolder } from '../../src';
import { MapDoc } from '../../src/editor';
import { firstLight, openDoc } from './helpers';

describe('picking', () => {
  const doc = firstLight().doc;

  it('finds the nearest thing within the radius, nearest first', () => {
    const hits = pickAll(doc, [590, 500], 60);
    expect(hits[0]?.ref).toEqual({ kind: 'start', index: 1 });
    expect(hits.map((h) => h.distance)).toEqual([...hits.map((h) => h.distance)].sort((a, b) => a - b));
    expect(pick(doc, [585, 712], 20)).toEqual({ kind: 'object', uid: 'o0001' });
    expect(pick(doc, [1900, 100], 30)).toBeNull();
  });

  it('can be limited to some kinds', () => {
    expect(pick(doc, [590, 490], 30, { kinds: ['object'] })).toBeNull();
    expect(pick(doc, [590, 490], 30, { kinds: ['start'] })).toEqual({ kind: 'start', index: 1 });
  });

  it('picks the points of derived paths too, but a hand-made path hides its derived twin', () => {
    const derived = [{ label: 'center', target: 1, points: [[1000, 1000], [900, 830]] as [number, number][] }];
    expect(pick(doc, [900, 832], 15, { kinds: ['aiPath'], derivedPaths: derived })).toEqual({ kind: 'aiPath', label: 'center', target: 1, index: 1 });
    const d = openDoc();
    d.apply({ op: 'ai.path.set', args: { label: 'center', target: 1, points: [[1000, 1000], [880, 800]] } });
    expect(pick(d.folder.doc, [900, 832], 15, { kinds: ['aiPath'], derivedPaths: derived })).toBeNull();
    expect(pick(d.folder.doc, [880, 800], 15, { kinds: ['aiPath'], derivedPaths: derived })).toEqual({ kind: 'aiPath', label: 'center', target: 1, index: 1 });
  });

  it('roads, bridges, water and areas are picked on their line or inside', () => {
    const d = openDoc();
    d.apply({ op: 'road.add', args: { type: 'dirt', points: [[100, 100], [500, 100]] } });
    d.apply({ op: 'bridge.add', args: { template: 'span', from: [100, 300], to: [300, 300] } });
    d.apply({ op: 'water.add', args: { kind: 'standing', height: 20, points: [[800, 100], [1000, 100], [1000, 300], [800, 300]] } });
    d.apply({ op: 'ai.area.set', args: { name: 'CombatZone', points: [[1200, 100], [1400, 100], [1400, 300]] } });
    const at = (x: number, y: number) => pick(d.folder.doc, [x, y], 12);
    expect(at(300, 104)).toEqual({ kind: 'road', uid: 'r01' });
    expect(at(200, 302)).toEqual({ kind: 'bridge', uid: 'b01' });
    expect(at(900, 200)).toEqual({ kind: 'water', uid: 'w01' });
    expect(at(1350, 150)).toEqual({ kind: 'aiArea', name: 'CombatZone' });
  });

  it('a rectangle takes the objects, starts and waypoints inside', () => {
    const refs = pickInRect(doc, [500, 400], [900, 800]);
    expect(refs).toContainEqual({ kind: 'start', index: 1 });
    expect(refs).toContainEqual({ kind: 'object', uid: 'o0001' });
    expect(refs).not.toContainEqual({ kind: 'start', index: 2 });
  });
});

describe('Selection', () => {
  it('sets, adds, toggles, clears and tells its listeners', () => {
    const s = new Selection();
    let n = 0;
    s.onChange(() => n++);
    s.set([{ kind: 'object', uid: 'o1' }]);
    s.add({ kind: 'start', index: 2 });
    s.toggle({ kind: 'object', uid: 'o1' });
    expect(s.refs).toEqual([{ kind: 'start', index: 2 }]);
    s.clear();
    s.clear();
    expect(s.size).toBe(0);
    expect(n).toBe(4);
  });

  it('prune forgets what an undo removed', () => {
    const d = openDoc();
    const s = new Selection();
    const { uids } = d.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [100, 100] } });
    s.set([{ kind: 'object', uid: uids[0] as string }, { kind: 'start', index: 1 }]);
    d.undo();
    s.prune(d.folder.doc);
    expect(s.refs).toEqual([{ kind: 'start', index: 1 }]);
  });
});

describe('water by flood fill', () => {
  /** A flat map with one basin and one separate basin. */
  function basins(): MapDoc {
    const d = new MapDoc(cloneFolder(firstLight()));
    const g = d.folder.doc.grid;
    d.folder.height.fill(60 * 256);
    for (let j = 0; j < g.samplesY; j++) for (let i = 0; i < g.samplesX; i++) {
      const wx = (i - g.border) * 10;
      const wy = (j - g.border) * 10;
      if (wx >= 300 && wx <= 500 && wy >= 300 && wy <= 500) d.folder.height[j * g.samplesX + i] = 10 * 256;
      if (wx >= 800 && wx <= 900 && wy >= 800 && wy <= 900) d.folder.height[j * g.samplesX + i] = 10 * 256;
    }
    return d;
  }

  it('traces the basin the click is in, not the other one, as a simple polygon', () => {
    const d = basins();
    const poly = floodOutline(d.folder, [400, 400], 30);
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    expect(Math.min(...xs)).toBeCloseTo(295, 0);
    expect(Math.max(...xs)).toBeCloseTo(505, 0);
    expect(Math.min(...ys)).toBeCloseTo(295, 0);
    expect(Math.max(...ys)).toBeCloseTo(505, 0);
    expect(poly.length).toBe(4);
  });

  it('keeps the water inside the playable area', () => {
    const d = basins();
    const g = d.folder.doc.grid;
    for (let j = 0; j < g.samplesY; j++) for (let i = 0; i < g.samplesX; i++) if (i < g.border + 3 && j > 60 && j < 100) d.folder.height[j * g.samplesX + i] = 10 * 256;
    const poly = floodOutline(d.folder, [10, 400], 30);
    expect(Math.min(...poly.map((p) => p[0]))).toBe(0);
  });

  it('refuses ground that is above the level', () => {
    expect(() => floodOutline(basins().folder, [600, 600], 30)).toThrow(/not below 30/);
  });

  it('the polygon the command writes passes the source validator', async () => {
    const { validateMapSrc } = await import('@threat-command/packs');
    const d = basins();
    d.apply({ op: 'water.flood', args: { at: [850, 850], height: 30 } });
    expect(validateMapSrc(d.folder.doc).ok).toBe(true);
  });
});
