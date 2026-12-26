// The ground-cover rules (map/groundCover.ts): what the paint lets grow, that a map always gets the same cover, and what keeps cover off roads, props, steep ground and the sea.
import { describe, expect, it } from 'vitest';
import { CHUNK, COVER_KINDS, COVER_RULES, CoverBlockers, DRAW_DISTANCE, F, MAX_SLOPE, PAD_RADIUS, STRIDE, coverDensity, fadeAt, hasCover, planChunk, type CoverKind, type CoverWorld } from '../../src/map/groundCover';

const T = 'u2050.terrain.';
const world = (over: Partial<CoverWorld> = {}): CoverWorld => ({
  width: 3200, height: 3200, typeAt: () => `${T}Grass`, heightAt: () => 60, blocked: () => false, starts: [], seed: 4242, ...over,
});
/** The kinds a chunk holds, with their instance counts, over a block of chunks. */
function kindsOver(w: CoverWorld, n = 6): Partial<Record<CoverKind, number>> {
  const out: Partial<Record<CoverKind, number>> = {};
  for (let j = 20; j < 20 + n; j++) for (let i = 20; i < 20 + n; i++) {
    const c = planChunk(w, i, j);
    for (const k of COVER_KINDS) { const d = c.kinds[k]; if (d !== undefined) out[k] = (out[k] ?? 0) + d.length / STRIDE; }
  }
  return out;
}

describe('the paint decides', () => {
  it('grass gets tufts and every flower colour, and no stubble or twigs', () => {
    const k = kindsOver(world());
    for (const kind of ['tuft', 'flowerW', 'flowerY', 'flowerV', 'weed'] as const) expect(k[kind] ?? 0, kind).toBeGreaterThan(0);
    expect(k.stubble).toBeUndefined();
    expect(k.twig).toBeUndefined();
  });
  it('grass is mostly tufts and flowers are sparser than tufts', () => {
    const k = kindsOver(world(), 10);
    expect(k.tuft as number).toBeGreaterThan(3 * ((k.flowerW ?? 0) + (k.flowerY ?? 0) + (k.flowerV ?? 0)));
  });
  it('dirt and gravel get weeds and pebbles, and never flowers or green tufts', () => {
    for (const t of ['Dirt', 'Gravel', 'Clay']) {
      const k = kindsOver(world({ typeAt: () => `${T}${t}` }), 10);
      expect(k.pebble ?? 0, t).toBeGreaterThan(0);
      expect(k.weed ?? 0, t).toBeGreaterThan(0);
      expect(k.tuft, t).toBeUndefined();
      expect(k.flowerW, t).toBeUndefined();
    }
  });
  it('dirt and gravel are sparse next to grass', () => {
    const grass = Object.values(kindsOver(world(), 8)).reduce((a, b) => a + (b ?? 0), 0);
    const dirt = Object.values(kindsOver(world({ typeAt: () => `${T}Dirt` }), 8)).reduce((a, b) => a + (b ?? 0), 0);
    expect(dirt).toBeLessThan(grass / 3);
  });
  it('a harvested field gets stubble and nothing green', () => {
    const k = kindsOver(world({ typeAt: () => `${T}Stubble` }));
    expect(k.stubble ?? 0).toBeGreaterThan(0);
    expect(k.tuft).toBeUndefined();
    expect(k.flowerW).toBeUndefined();
  });
  it.each(['Cobble', 'CobbleOld', 'Paving', 'Rock', 'Cliff', 'Road', 'Water', 'CropRows'])('%s gets nothing', (t) => {
    expect(hasCover(`${T}${t}`)).toBe(false);
    for (const k of COVER_KINDS) expect(coverDensity(`${T}${t}`, k)).toBe(0);
    expect(kindsOver(world({ typeAt: () => `${T}${t}` }))).toEqual({});
  });
  it('off the map (no type) gets nothing', () => {
    expect(kindsOver(world({ typeAt: () => null }))).toEqual({});
  });
  it('every rule names a known kind and a density in (0, 0.2]', () => {
    for (const [type, rule] of Object.entries(COVER_RULES)) for (const [kind, d] of Object.entries(rule)) {
      expect(COVER_KINDS, `${type} ${kind}`).toContain(kind);
      expect(d as number).toBeGreaterThan(0);
      expect(d as number).toBeLessThanOrEqual(0.2);
    }
  });
});

describe('where cover does not grow', () => {
  it('not on steep ground, not on slopes past the limit, thinned on the way', () => {
    const rise = (s: number) => world({ heightAt: (x) => 60 + x * s });
    const flat = Object.values(kindsOver(rise(0), 8)).reduce((a, b) => a + (b ?? 0), 0);
    const steep = Object.values(kindsOver(rise(MAX_SLOPE + 0.05), 8)).reduce((a, b) => a + (b ?? 0), 0);
    const mid = Object.values(kindsOver(rise(0.4), 8)).reduce((a, b) => a + (b ?? 0), 0);
    expect(flat).toBeGreaterThan(1000);
    expect(steep).toBe(0);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(flat * 0.8);
  });
  it('not where a blocker says no, and everything it lets through is outside it', () => {
    const b = new CoverBlockers(3200, [{ from: [600, 700], to: [900, 700], clear: 20 }], [{ x: 700, y: 760, r: 25 }]);
    const w = world({ blocked: (x, y) => b.blocked(x, y) });
    for (let j = 18; j < 28; j++) for (let i = 18; i < 30; i++) {
      const c = planChunk(w, i, j);
      for (const kind of COVER_KINDS) {
        const d = c.kinds[kind];
        if (d === undefined) continue;
        for (let o = 0; o < d.length; o += STRIDE) {
          const x = d[o + F.x] as number, y = d[o + F.y] as number;
          expect(Math.abs(y - 700) < 20 && x >= 600 && x <= 900, `road ${x},${y}`).toBe(false);
          expect(Math.hypot(x - 700, y - 760) < 25, `disc ${x},${y}`).toBe(false);
        }
      }
    }
    // and the same area without the blocker is not empty there
    const open = planChunk(world(), 22, 22);
    expect(open.count).toBeGreaterThan(20);
  });
  it('a base pad is thinned, not emptied', () => {
    const at = (starts: CoverWorld['starts']): number => {
      let n = 0;
      for (let j = 18; j < 28; j++) for (let i = 18; i < 28; i++) n += planChunk(world({ starts }), i, j).count;
      return n;
    };
    const plain = at([]);
    const pad = at([[22.5 * CHUNK, 22.5 * CHUNK]]);
    expect(pad).toBeGreaterThan(0);
    expect(pad).toBeLessThan(plain * 0.9);
    expect(PAD_RADIUS).toBeGreaterThan(40);
  });
  it('the blocker grid finds a long diagonal road anywhere along it, and nothing far from it', () => {
    const b = new CoverBlockers(3200, [{ from: [100, 100], to: [2900, 2700], clear: 18 }], []);
    for (const t of [0.05, 0.3, 0.5, 0.77, 0.98]) expect(b.blocked(100 + 2800 * t, 100 + 2600 * t), `t ${t}`).toBe(true);
    expect(b.blocked(100 + 2800 * 0.5, 100 + 2600 * 0.5 + 60)).toBe(false);
    expect(b.blocked(3000, 100)).toBe(false);
  });
});

describe('deterministic from position', () => {
  const snapshot = (w: CoverWorld) => JSON.stringify([[7, 9], [20, 20], [41, 3], [60, 60]].map(([i, j]) => { const c = planChunk(w, i as number, j as number); return COVER_KINDS.map((k) => Array.from(c.kinds[k] ?? [])); }));
  it('the same chunk of the same map is the same bytes, however often and in whatever order it is asked', () => {
    const a = snapshot(world());
    planChunk(world(), 33, 33); // asking another chunk first changes nothing
    expect(snapshot(world())).toBe(a);
    expect(a.length).toBeGreaterThan(2000);
  });
  it('another map seed gives another scatter', () => {
    expect(snapshot(world({ seed: 4243 }))).not.toBe(snapshot(world()));
  });
  it('a chunk does not depend on its neighbours: the world made of one chunk gives the same instances there', () => {
    const w = world();
    const alone = planChunk({ ...w, typeAt: (x, y) => (Math.floor(x / CHUNK) === 20 && Math.floor(y / CHUNK) === 20 ? w.typeAt(x, y) : null) }, 20, 20);
    expect(Array.from(alone.kinds.tuft ?? [])).toEqual(Array.from(planChunk(w, 20, 20).kinds.tuft ?? []));
  });
  it('every instance lies inside its chunk, on the ground height, with a unit turn and a rank in [0, 1)', () => {
    const c = planChunk(world({ heightAt: () => 61.5 }), 25, 31);
    expect(c.count).toBeGreaterThan(30);
    for (const kind of COVER_KINDS) {
      const d = c.kinds[kind];
      if (d === undefined) continue;
      for (let o = 0; o < d.length; o += STRIDE) {
        expect(d[o + F.x]).toBeGreaterThanOrEqual(25 * CHUNK); expect(d[o + F.x]).toBeLessThan(26 * CHUNK);
        expect(d[o + F.y]).toBeGreaterThanOrEqual(31 * CHUNK); expect(d[o + F.y]).toBeLessThan(32 * CHUNK);
        expect(d[o + F.z]).toBeCloseTo(61.5, 3);
        expect(Math.hypot(d[o + F.c] as number, d[o + F.s] as number)).toBeCloseTo(1, 4);
        expect(d[o + F.u]).toBeGreaterThanOrEqual(0); expect(d[o + F.u]).toBeLessThan(1);
        for (const ch of [F.r, F.g, F.b]) { expect(d[o + ch]).toBeGreaterThan(0.2); expect(d[o + ch]).toBeLessThanOrEqual(1); }
      }
    }
  });
});

describe('distance fade', () => {
  it('everything near is drawn at full size, nothing past the kind\'s distance, and the share thins in between', () => {
    expect(fadeAt('tuft', 10, 0.99)).toBe(1);
    expect(fadeAt('tuft', DRAW_DISTANCE.tuft, 0)).toBe(0);
    expect(fadeAt('tuft', DRAW_DISTANCE.tuft + 50, 0)).toBe(0);
    const mid = 0.75 * DRAW_DISTANCE.tuft;
    let kept = 0;
    for (let i = 0; i < 1000; i++) if (fadeAt('tuft', mid, i / 1000) > 0) kept++;
    expect(kept).toBeGreaterThan(400);
    expect(kept).toBeLessThan(600);
    expect(fadeAt('tuft', mid, 0.01)).toBeLessThan(1); // the survivors shrink towards the edge
  });
  it('small things go sooner than tufts', () => {
    expect(DRAW_DISTANCE.pebble).toBeLessThan(DRAW_DISTANCE.tuft);
    expect(DRAW_DISTANCE.twig).toBeLessThan(DRAW_DISTANCE.tuft);
  });
});
