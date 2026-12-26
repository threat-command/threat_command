// The symmetry groups (docs/plans/maps-2050.md 4.3 stage 1): every element is a symmetry of the square's sample grid where the group says it is exact, the fundamental domain
// is reached by `canon`, and the pairs of (symmetry, players) the generator refuses name what exists.
import { describe, expect, it } from 'vitest';
import { groupNameOf, groupOf, makeGroup, symmetrize, symmetrizeCells } from '../../src';
import type { GroupName } from '../../src';
import { ObjectSink } from '../../src/generate/objects';

const W = 400;
const NAMES: GroupName[] = ['none', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'd4', 'mx', 'my', 'md', 'mxy'];
const ORDERS: Record<GroupName, number> = { none: 1, c2: 2, c3: 3, c4: 4, c5: 5, c6: 6, c7: 7, d4: 8, mx: 2, my: 2, md: 2, mxy: 4 };

describe('groups', () => {
  it.each(NAMES)('%s has its order, the identity first, and is closed: element after element is an element', (name) => {
    const g = makeGroup(name, W, W);
    expect(g.order).toBe(ORDERS[name]);
    expect(g.apply(0, [123, 77])).toEqual([123, 77]);
    const p: [number, number] = [310, 95];
    const images = Array.from({ length: g.order }, (_, k) => g.apply(k, p));
    for (let a = 0; a < g.order; a++) {
      for (let k = 0; k < g.order; k++) {
        const q = g.apply(k, images[a] as [number, number]);
        expect(images.some((im) => Math.abs(im[0] - q[0]) < 1e-6 && Math.abs(im[1] - q[1]) < 1e-6), `${name}: element ${k} of image ${a}`).toBe(true);
      }
    }
  });

  it.each(NAMES)('%s: every point of an orbit has the same canonical point (exactly where the group is grid-exact)', (name) => {
    const g = makeGroup(name, W, W);
    for (const p of [[310, 95], [12, 380], [200.5, 31], [77, 77], [133, 310]] as [number, number][]) {
      const c0 = g.canon(p);
      for (let k = 0; k < g.order; k++) {
        const c = g.canon(g.apply(k, p));
        if (g.exact) expect(c).toEqual(c0);
        else { expect(Math.abs(c[0] - c0[0])).toBeLessThan(1e-6); expect(Math.abs(c[1] - c0[1])).toBeLessThan(1e-6); }
      }
    }
  });

  it('a rotation by 120, 72, 60 or 360/7 degrees is not grid-exact, and 180, 90 and the mirrors are', () => {
    for (const n of NAMES) expect(makeGroup(n, W, W).exact, n).toBe(['none', 'c2', 'c4', 'd4', 'mx', 'my', 'md', 'mxy'].includes(n));
  });

  it('exact groups map integer sample positions onto integer sample positions', () => {
    for (const n of ['c2', 'c4', 'd4', 'mx', 'my', 'md', 'mxy'] as GroupName[]) {
      const g = makeGroup(n, W, W);
      for (let k = 0; k < g.order; k++) for (const p of [[10, 20], [390, 150], [200, 200]] as [number, number][]) {
        const q = g.apply(k, p);
        expect(Number.isInteger(q[0]) && Number.isInteger(q[1]), `${n} ${k}`).toBe(true);
      }
    }
  });
});

describe('which pairs of (symmetry, players) exist', () => {
  it('auto and rotate: a rotation by 360/n, and for 8 the dihedral group of the square (two starts a quadrant, mirror images)', () => {
    for (const n of [2, 3, 4, 5, 6, 7]) expect(groupNameOf('auto', n)).toBe(`c${n}`);
    expect(groupNameOf('rotate', 8)).toBe('d4');
    expect(groupNameOf('none', 5)).toBe('none');
  });
  it('a mirror needs the player count its orbit has, and says what to use instead', () => {
    expect(groupNameOf('mirror-x', 2)).toBe('mx');
    expect(() => groupNameOf('mirror-x', 4)).toThrow(/2-player.*mirror-xy/);
    expect(groupNameOf('mirror-xy', 4)).toBe('mxy');
    expect(() => groupNameOf('mirror-xy', 6)).toThrow(/2 or 4/);
    expect(() => groupNameOf('auto', 9)).toThrow(/2..8/);
    expect(() => groupNameOf('spiral', 3)).toThrow(/unknown symmetry/);
  });
});

describe('symmetrize: a field becomes the copy of its fundamental domain', () => {
  const shape = { sx: 41, sy: 41, border: 5 };
  const noise = (): Float64Array => { const a = new Float64Array(41 * 41); for (let i = 0; i < a.length; i++) a[i] = (i * 2654435761) % 1000; return a; };

  it.each(['c2', 'c4', 'd4', 'mx', 'md', 'mxy'] as GroupName[])('%s: afterwards the field is exactly its own image under every element', (name) => {
    const g = makeGroup(name, 310, 310); // (41 - 1 - 2 * 5) cells = 30 cells = 300 units; the centre is 150 + 0... samples run -50..350
    const gc = makeGroup(name, 300, 300);
    void g;
    const f = symmetrize(gc, shape, noise());
    for (let j = 0; j < 41; j++) for (let i = 0; i < 41; i++) {
      for (let k = 1; k < gc.order; k++) {
        const q = gc.apply(k, [(i - 5) * 10, (j - 5) * 10]);
        const qi = Math.round(q[0] / 10) + 5;
        const qj = Math.round(q[1] / 10) + 5;
        if (qi < 0 || qj < 0 || qi > 40 || qj > 40) continue;
        expect(f[qj * 41 + qi], `${name} ${i},${j} -> ${qi},${qj}`).toBe(f[j * 41 + i]);
      }
    }
  });

  it('the wedge keeps its own values (the rest is copied from it)', () => {
    const g = makeGroup('c2', 300, 300);
    const a = noise();
    const f = symmetrize(g, shape, a);
    let kept = 0;
    for (let j = 0; j < 41; j++) for (let i = 0; i < 41; i++) { const c = g.canon([(i - 5) * 10, (j - 5) * 10]); if (c[0] === (i - 5) * 10 && c[1] === (j - 5) * 10) { expect(f[j * 41 + i]).toBe(a[j * 41 + i]); kept++; } }
    expect(kept).toBeGreaterThan(500);
  });

  it('a group that is not grid-exact interpolates, and cells are copied by nearest', () => {
    const g = makeGroup('c3', 300, 300);
    const f = symmetrize(g, shape, noise());
    expect(Array.from(f).every(Number.isFinite)).toBe(true);
    const cells = new Uint8Array(40 * 40).map((_, i) => (i % 7 === 0 ? 255 : 0));
    const s = symmetrizeCells(g, shape, cells);
    expect(s.length).toBe(cells.length);
    expect(new Set(s)).toEqual(new Set([0, 255]));
  });
});

describe('ObjectSink: an object is placed once per distinct image', () => {
  it('a point on the centre is one object; a point off it is |G|; headings turn with the element', () => {
    const g = groupOf('auto', 4, 400, 400);
    const sink = new ObjectSink(g);
    expect(sink.addOrbit('t', [200, 200], 'neutral')).toHaveLength(1);
    expect(sink.addOrbit('t', [300, 200], 'neutral', 0)).toHaveLength(4);
    const turned = sink.list.slice(1).map((o) => o.angle).sort((a, b) => a - b);
    expect(turned.map((a) => Math.round((a * 2) / Math.PI))).toEqual([0, 1, 2, 3]);
    expect(sink.list.map((o) => o.uid)).toEqual(['o0001', 'o0002', 'o0003', 'o0004', 'o0005']);
  });
});

describe('c6 (six players, Brightmesa): fair to the nearest cell, not exact', () => {
  const g = makeGroup('c6', 500, 500); // 50 cells of 10

  it('is not grid-exact, but six sixth turns come home and every image stays on the same ring round the centre', () => {
    expect(g.exact).toBe(false);
    for (const p of [[310, 95], [95, 310], [455, 275]] as [number, number][]) {
      let q: [number, number] = p;
      for (let k = 0; k < 6; k++) q = g.apply(1, q) as [number, number];
      expect(Math.abs(q[0] - p[0])).toBeLessThan(1e-6); expect(Math.abs(q[1] - p[1])).toBeLessThan(1e-6);
      const r0 = Math.hypot(p[0] - 250, p[1] - 250);
      for (let k = 1; k < 6; k++) { const im = g.apply(k, p); expect(Math.abs(Math.hypot(im[0] - 250, im[1] - 250) - r0)).toBeLessThan(1e-6); }
    }
  });

  it('a cell raster copied from the fundamental domain matches itself within one cell under every sixth turn, while c4 stays exact sample for sample', () => {
    const cells = new Uint8Array(50 * 50);
    for (let j = 0; j < 50; j++) for (let i = 0; i < 50; i++) { const d = Math.hypot(i * 10 + 5 - 250, j * 10 + 5 - 250); cells[j * 50 + i] = d > 120 && d < 160 ? 1 : 0; }
    const shape = { sx: 51, sy: 51, border: 0 };
    const s = symmetrizeCells(g, shape, cells);
    let bad = 0; let n = 0;
    for (let j = 0; j < 50; j++) for (let i = 0; i < 50; i++) for (let k = 1; k < 6; k++) {
      const q = g.apply(k, [i * 10 + 5, j * 10 + 5]); const qi = Math.floor(q[0] / 10); const qj = Math.floor(q[1] / 10);
      if (qi < 0 || qj < 0 || qi > 49 || qj > 49) continue;
      n++;
      let hit = false;
      for (let dj = -1; dj <= 1 && !hit; dj++) for (let di = -1; di <= 1 && !hit; di++) { const a = qi + di; const b = qj + dj; if (a >= 0 && b >= 0 && a < 50 && b < 50 && s[b * 50 + a] === s[j * 50 + i]) hit = true; }
      if (!hit) bad++;
    }
    expect(n).toBeGreaterThan(5000);
    expect(bad).toBe(0);
    const s4 = symmetrizeCells(makeGroup('c4', 500, 500), shape, cells);
    let off = 0;
    for (let j = 0; j < 50; j++) for (let i = 0; i < 50; i++) if (s4[j * 50 + i] !== s4[(49 - i) * 50 + j]) off++;
    expect(off).toBe(0);
  });
});
