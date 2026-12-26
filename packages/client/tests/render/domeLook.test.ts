// The 2050 Canopy's hard-light dome as drawn (docs/components/dome-shield.md R6, R7): the shell's panels, the tracker's reading of the dome list and the three events, and the instance
// numbers a frame writes.
import { describe, expect, it } from 'vitest';
import type { DomeView, SimEvent } from '@threat-command/sim';
import { DOME_LOOK, DomeTracker, domeGeometry, domeInstances, hexInto, hitStrength, type DomePlace } from '../../src/render/domeLook';

const view = (charge: number, x = 400, y = 300, id = 7, owner = 1): DomeView => ({ id, owner, x, y, radius: 110, charge });
const place = (at: { x: number; y: number } | null = null): DomePlace => ({
  carrierAt: (_id, out) => { if (at === null) return false; out.x = at.x; out.y = at.y; return true; },
  heightAt: () => 12,
  colorOf: (o) => (o === 1 ? '#3366ff' : '#ff8800'),
});
const soaked = (amount: number, pos?: { x: number; y: number; z: number }): SimEvent => ({ type: 'domeSoaked', tick: 1, dome: 7, amount, ...(pos === undefined ? {} : { pos }) });

describe('domeGeometry', () => {
  const g = domeGeometry(2);
  it('is the upper half of a twice-subdivided icosphere: 160 flat panels, three unshared vertices each', () => {
    expect(g.panels).toBe(160);
    expect(g.positions.length).toBe(160 * 9);
    expect(g.facet.length).toBe(160 * 12);
  });
  it('stands on a clean circle: no vertex below the ground, 20 edges along y = 0, every vertex on the unit sphere', () => {
    let low = Infinity, onGround = 0;
    for (let i = 0; i < g.positions.length; i += 3) {
      const [x, y, z] = [g.positions[i] as number, g.positions[i + 1] as number, g.positions[i + 2] as number];
      low = Math.min(low, y);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
      if (Math.abs(y) < 1e-6) onGround++;
    }
    expect(low).toBeGreaterThanOrEqual(-1e-6);
    // 20 panels have an edge on the ground (two vertices each) and 20 more touch it at a corner
    expect(onGround).toBe(20 * 2 + 20);
  });
  it('a panel\'s three vertices share its centre and its number, and carry one corner weight each', () => {
    for (let f = 0; f < g.panels; f++) {
      const w = [0, 1, 2].map((q) => [...g.facet.slice((f * 3 + q) * 4, (f * 3 + q) * 4 + 4)]);
      expect(w[1]).toEqual(w[0]);
      expect(w[2]).toEqual(w[0]);
      const b = [...g.bary.slice(f * 9, f * 9 + 9)];
      expect(b).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
  });
});

describe('hexInto and hitStrength', () => {
  it('reads #rrggbb and #rgb; anything else is a light grey', () => {
    const out = new Float32Array(3);
    hexInto('#ff8000', out, 0);
    expect([...out].map((v) => Math.round(v * 255))).toEqual([255, 128, 0]);
    hexInto('#0f0', out, 0);
    expect([...out]).toEqual([0, 1, 0]);
    hexInto('nope', out, 0);
    expect(out[0]).toBeCloseTo(0.75);
  });
  it('a small hit still shows, a big one does not white out: 0.45 at nothing, about 0.64 at 20 points, 1 from 160', () => {
    expect(hitStrength(0)).toBeCloseTo(0.45);
    expect(hitStrength(20)).toBeCloseTo(0.6445, 3);
    expect(hitStrength(160)).toBe(1);
    expect(hitStrength(5000)).toBe(1);
  });
});

describe('DomeTracker', () => {
  it('a dome first seen standing builds up (raised), follows its carrier, and carries the owner colour and the charge', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(1)], 10, 1);
    expect(t.write(out, 10.1, place({ x: 405, y: 298 }), 4)).toBe(1);
    expect([...out.centre.slice(0, 4)]).toEqual([405, 12, -298, 110]);
    expect([...out.tint.slice(0, 4)].map((v) => Math.round(v * 255))).toEqual([51, 102, 255, 255]);
    expect(out.state[0]).toBe(-1);
    expect(out.state[1]).toBeCloseTo(0.1, 5);
  });
  it('on a slope the foot follows the ground plane: height at the centre, the slope along Babylon x and z (sim north is -z)', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(1)], 0, 1);
    t.write(out, 0, { ...place(), heightAt: (x, y) => 0.1 * x + 0.2 * y }, 4);
    expect(out.centre[1]).toBeCloseTo(0.1 * 400 + 0.2 * 300, 4);
    expect(out.misc[2]).toBeCloseTo(0.1, 5);
    expect(out.misc[3]).toBeCloseTo(-0.2, 5);
  });
  it('the drawn charge eases after the told one rather than stepping a tick at a time', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(1)], 0, 1);
    t.sync([view(0.5)], 0.1, 2);
    t.write(out, 0.1, place(), 4);
    const eased = 1 - 0.5 * (1 - Math.exp(-0.1 * DOME_LOOK.chargeEase));
    expect(out.tint[3]).toBeCloseTo(eased, 5);
  });
  it('a soaked hit is drawn on the side facing the shooter at the hit height; two hits keep two slots; a hit with no shooter lights the crown', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(1)], 0, 1);
    t.event(soaked(45, { x: 500, y: 300, z: 0 }), 0); // due east of the centre
    t.event(soaked(160), 0.2);
    t.write(out, 0.3, place(), 4);
    const el = DOME_LOOK.hitElevation;
    expect(out.hitA[0]).toBeCloseTo(Math.cos(el));
    expect(out.hitA[1]).toBeCloseTo(Math.sin(el));
    expect(out.hitA[2]).toBeCloseTo(0);
    expect(out.hitA[3]).toBeCloseTo(0.3, 5);
    expect([...out.hitB.slice(0, 3)]).toEqual([0, 1, 0]);
    expect(out.hitB[3]).toBeCloseTo(0.1, 5);
    expect(out.state[2]).toBeCloseTo(hitStrength(45));
    expect(out.state[3]).toBe(1);
    // north of the centre (sim +y) is Babylon -z
    t.event(soaked(10, { x: 400, y: 400, z: 0 }), 0.3);
    t.write(out, 0.3, place(), 4);
    expect(out.hitA[2]).toBeCloseTo(-Math.cos(el));
    // an old hit is not drawn
    t.write(out, 0.3 + DOME_LOOK.hitSeconds + 0.01, place(), 4);
    expect(out.hitA[3]).toBe(-1);
    expect(out.hitB[3]).toBe(-1);
  });
  it('broken: the shatter clock runs from the break; restored: it stops and the restore clock starts', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(0.1)], 0, 1);
    t.sync([view(0)], 1, 2);
    t.event({ type: 'domeBroken', tick: 2, dome: 7 }, 1);
    t.write(out, 1.25, place(), 4);
    expect(out.state[0]).toBeCloseTo(0.25, 5);
    t.sync([view(0.01)], 6, 160);
    t.event({ type: 'domeRestored', tick: 160, dome: 7 }, 6);
    t.write(out, 6.2, place(), 4);
    expect(out.state[0]).toBe(-1);
    expect(out.state[1]).toBeCloseTo(0.2, 5);
  });
  it('a dome first seen at 0 is down already: no shatter plays, only the down ring', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(0)], 5, 1);
    t.write(out, 5, place(), 4);
    expect(out.state[0]).toBeGreaterThanOrEqual(DOME_LOOK.shatterSeconds);
    expect(out.state[1]).toBe(-1);
  });
  it('a standing dome whose carrier is lost shatters where it was drawn, then is forgotten; one already down just goes', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(1), view(0, 900, 900, 8)], 0, 1);
    t.write(out, 0, place({ x: 410, y: 300 }), 4);
    t.sync([], 0.5, 2);
    expect(t.size).toBe(1);
    expect(t.write(out, 0.6, place(null), 4)).toBe(1);
    expect(out.centre[0]).toBe(410);
    expect(out.state[0]).toBeCloseTo(0.1, 5);
    expect(out.misc[1]).toBe(1);
    t.sync([], 0.5 + DOME_LOOK.shatterSeconds + 0.01, 3);
    expect(t.size).toBe(0);
  });
  it('a tick that goes back (a load, a new game) forgets every dome', () => {
    const t = new DomeTracker();
    t.sync([view(1)], 0, 500);
    t.sync([], 0.1, 3);
    expect(t.size).toBe(0);
  });
  it('other events are ignored, and so are events for a dome it does not follow', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([view(1)], 0, 1);
    t.event({ type: 'domeSoaked', tick: 1, dome: 99, amount: 50 }, 0);
    t.event({ type: 'objectDied', tick: 1, id: 7 } as unknown as SimEvent, 0);
    t.write(out, 0.1, place(), 4);
    expect(out.hitA[3]).toBe(-1);
  });
  it('a frame with the same domes writes in place: the buffers are the ones made at the start', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    const before = out.centre;
    t.sync([view(1)], 0, 1);
    t.write(out, 0, place(), 4);
    t.sync([view(1, 420)], 0.03, 2);
    t.write(out, 0.03, place(), 4);
    expect(out.centre).toBe(before);
    expect(out.centre[0]).toBe(420);
  });
});

describe('DomeTracker, the doubled dome', () => {
  it('a dome told with a capacity (Stand Fast doubling it, newer sims only) is drawn doubled; without the field it is plain again', () => {
    const t = new DomeTracker();
    const out = domeInstances(4);
    t.sync([{ ...view(1), capacity: 1200 } as DomeView], 0, 1);
    t.write(out, 0, place(), 4);
    expect(out.misc[1]).toBe(2);
    t.sync([view(1)], 0.1, 2);
    t.write(out, 0.1, place(), 4);
    expect(out.misc[1]).toBe(0);
  });
});
