// The WP-C vectors of tests/vectors/m6c.json, typed by hand (docs/components/flammable.md, fire-field.md, heal-contain.md, propaganda-tower.md, fences.md).
import { describe, expect, it } from 'vitest';
import { hasStatus } from '../../src';
import { fenceCells } from '../../src/path/classify';
import type { PathfinderImpl } from '../../src/path/queue';
import { c6World } from '../fixtures/c6World';
import vectors from './m6c.json';

describe('vectors (tests/vectors/m6c.json)', () => {
  it('flammable: the health timeline after 20 flame damage (GEN-C-V1)', () => {
    const v = vectors.flammable;
    const w = c6World();
    const t = w.make(v.template, 1, 400, 400);
    w.step();
    w.hit(t, v.hit.amount, v.hit.type);
    let ran = 0;
    expect(v.health.length).toBeGreaterThanOrEqual(8);
    for (const row of v.health) {
      w.step(row.after - ran);
      ran = row.after;
      expect(w.hp(t), `after ${row.after}`).toBe(row.is);
    }
  });

  it('flammable: whether the flame damage reaches the limit (GEN-C-V2)', () => {
    expect(vectors.flameLimit.length).toBe(4);
    for (const v of vectors.flameLimit) {
      const w = c6World();
      const t = w.make('fx.zC6.Burnable', 1, 400, 400);
      w.step();
      let ran = 0;
      for (const [after, amount] of v.hits as [number, number][]) {
        w.step(after - ran);
        ran = after;
        w.hit(t, amount, 'flame');
      }
      expect(hasStatus(t.status, 'aflame'), v.name).toBe(v.aflame);
    }
  });

  it('fire field: the victim\'s health at the stated ticks after creation (GEN-C-V3)', () => {
    const v = vectors.fireField;
    const w = c6World();
    const victim = w.make(v.victim, 1, 410, 400);
    w.make(v.field, 2, 400, 400);
    let ran = 0;
    for (const row of v.health) {
      w.step(row.after - ran);
      ran = row.after;
      expect(w.hp(victim), `after ${row.after}`).toBe(row.is);
    }
  });

  it('heal contain: the rider\'s health and place at the stated ticks after going in (GEN-C-V4)', () => {
    const v = vectors.healContain;
    const w = c6World();
    const b = w.make('fx.zC6.Barracks', 1, 400, 400);
    const r = w.make(v.rider, 1, 460, 400);
    w.hit(r, v.damage, 'unresistable');
    b.slots.contain!.add(r);
    let ran = 0;
    for (const row of v.timeline) {
      w.step(row.after - ran);
      ran = row.after;
      expect(w.hp(r), `health after ${row.after}`).toBe(row.health);
      expect(r.containedBy !== null, `inside after ${row.after}`).toBe(row.inside);
    }
  });

  it('propaganda tower: the healing of a ranger that starts at 60 (GEN-C-V5)', () => {
    const v = vectors.propaganda;
    const w = c6World();
    w.make('fx.zC6.Tower', 1, 400, 400);
    const r = w.make('fx.zC6.Squishy', 1, 450, 400);
    w.hit(r, v.damage, 'unresistable');
    let ran = 0;
    for (const row of v.timeline) {
      w.step(row.after - ran);
      ran = row.after;
      expect(w.hp(r), `after ${row.after}`).toBeCloseTo(row.health, 6);
    }
  });

  it('fences: the cells of a strip for a position, heading, width and offset (GEN-C-V6)', () => {
    const w = c6World();
    const g = (w.world.services.pathfinder as PathfinderImpl).grid;
    const ox = Math.round(g.originX / 10);
    const oy = Math.round(g.originY / 10);
    expect(vectors.fenceCells.length).toBe(3);
    for (const v of vectors.fenceCells) {
      const got = fenceCells(g, { x: v.pos[0]!, y: v.pos[1]!, z: 0 }, (v.yawDeg * Math.PI) / 180, v.width, v.xOffset).map((i) => [g.cxOf(i) + ox, g.cyOf(i) + oy]);
      expect(got, `${JSON.stringify(v.pos)} yaw ${v.yawDeg} offset ${v.xOffset}`).toEqual(v.cells);
    }
  });
});
