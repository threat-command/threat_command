// A jet on a 2050 airfield stays clear of the tall parts of the building (solar.io, 2026-12-13, looking at the Kiln Airstrip in game: jets taxied through the deck's west wall into the tower annex before take-off).
// The deck points the jets use (hangar, parking, prep, lane start) come from tools/content/airfield-decks.json and the committed rules; the building's tall parts and the jets' outlines are the measurements
// recorded next to them in that file (`clearance`, `aircraft`). For each airfield the longest aircraft that uses its four slots is made four times, parked, then each in turn takes off, flies, comes back, lands
// and parks again; at every tick of all of it the outline of every jet is laid on the model frame of the airfield and tested against the walls and the tower, and the jets that stand still against the deck's outline.
import { describe, expect, it } from 'vitest';
import { artIndex, bindings, clearHeightOf, decks, outlineOf, outlineOfBox, overlap, runSorties } from '../fixtures/airfieldTaxi';

/** The four jets of one tick must all be in the air within this many ticks of the order (30 ticks a second: 2.5 s; three rises one gap apart and the last one's climb). */
const AIRBORNE_WITHIN_TICKS = 75;
/** Two rises on one airfield start at least this many ticks apart (control.ts LIFT_GAP): ordered up together, they lift in pad order, one gap apart. */
const LIFT_GAP = 15;
/** A landing jet is on its column this many ticks after its handover at 60 units (eea1ad3af: 29 to 101 on these two fields; now 15 to 17). */
const CLOSE_TICKS = 20;
/** The return order until all four stand parked, Flight Deck then Airstrip. Measured at this engine: 512 and 496. eea1ad3af took 549 and 525, so this bound fails it on both fields. */
const RETURN_TICKS = 520;

describe('aircraft outlines and the building they are tested against', () => {
  it('the recorded outline of each aircraft is the size of its model in the art index at its binding scale', () => {
    for (const [id, a] of Object.entries(decks.aircraft)) {
      const [length, , span] = artIndex.extents[id]!;
      const scale = bindings[id]!.scale;
      expect(a.length, `${id} length`).toBeCloseTo(length * scale, 1);
      expect(a.span, `${id} span`).toBeCloseTo(span * scale, 1);
      const xs = a.hull.map((p) => p[0]);
      const zs = a.hull.map((p) => p[1]);
      expect(Math.max(...xs) - Math.min(...xs), `${id} hull length`).toBeCloseTo(a.length, 0);
      expect(Math.max(...zs) - Math.min(...zs), `${id} hull span`).toBeCloseTo(a.span, 0);
    }
  });

  it('the test can see a jet standing in the tower: a Flint on the Airstrip at its old lane start (x -36.5, z -1) is deep in the annex and the west wall', () => {
    const hull = decks.aircraft['u2050.Flint']!.hull;
    const tall = decks.objects['u2050.Airstrip']!.clearance.tall;
    const annex = tall.find((t) => t.name === 'annex tower')!;
    const west = tall.find((t) => t.name === 'west wall')!;
    const at = outlineOf(hull, -36.5, -1, 0);
    expect(overlap(at, outlineOfBox(annex))).toBeGreaterThan(15);
    expect(overlap(at, outlineOfBox(west))).toBeGreaterThan(2);
    // parked on its pad (x -11, z -19.5) the same jet is clear of both
    const parked = outlineOf(hull, -11, -19.5, 0);
    expect(overlap(parked, outlineOfBox(annex))).toBe(0);
    expect(overlap(parked, outlineOfBox(west))).toBe(0);
  });

  it('every wall and tower of the building is above the deck by at least the height the measurement cut at, and the walls a rolling jet may cross are in the list', () => {
    for (const [id, o] of Object.entries(decks.objects)) {
      for (const t of o.clearance.tall) expect(t.top, `${id} ${t.name}`).toBeGreaterThanOrEqual(5);
      for (const name of o.clearance.rollingMayCross) expect(o.clearance.tall.map((t) => t.name), `${id} rollingMayCross ${name}`).toContain(name);
    }
  });
});

describe('a jet on the deck keeps clear of the tall parts of the building through a whole sortie', () => {
  // the longest aircraft that uses each airfield's four slots (the Airstrip's Bison and the Flight Deck's Mantis are helicopters and use the pad, not the slots)
  for (const [name, field, unit] of [['Flight Deck', 'u2050.FlightDeck', 'u2050.Comet'], ['Airstrip', 'u2050.Airstrip', 'u2050.Flint']] as const) {
    it(`${name}: four ${unit.slice(6)}s, one on each slot, park, take off, return, land and park again without a hull point inside a wall or the tower, standing still or turning, and stay over the deck`, () => {
      const r = runSorties(field, unit);
      expect(r.slotsDone, 'every slot completed its sortie').toEqual([0, 1, 2, 3]);
      expect(r.faults, JSON.stringify(r.faults.slice(0, 6))).toEqual([]);
    }, 300_000);
  }
});

describe('four jets ordered up in one tick rise straight off their pads, fly on, come home and park on them', () => {
  for (const [name, field, unit] of [['Flight Deck', 'u2050.FlightDeck', 'u2050.Comet'], ['Airstrip', 'u2050.Airstrip', 'u2050.Flint']] as const) {
    it(`${name}: four ${unit.slice(6)}s ordered up together are all airborne within ${AIRBORNE_WITHIN_TICKS} ticks, rises start at least ${LIFT_GAP} ticks apart, none touches another hull or a wall or the tower on or over the deck below the clearing height, a departing jet touches no other aircraft until it is 300 from the airfield, and each parks exactly on its own pad`, () => {
      const r = runSorties(field, unit, undefined, undefined, 0, true);
      expect(r.slotsDone, 'every jet was airborne').toEqual([0, 1, 2, 3]);
      expect(r.airborneTicks, 'ticks from the order until all four were airborne').toBeLessThanOrEqual(AIRBORNE_WITHIN_TICKS);
      expect(r.liftTicks.length, 'four rises').toBe(4);
      expect(r.liftTicks[0], `the first rise starts on the order's tick, not after a wait (${JSON.stringify(r.liftTicks)})`).toBeLessThanOrEqual(1);
      for (let i = 1; i < 4; i++) expect(r.liftTicks[i]! - r.liftTicks[i - 1]!, `rise ${i} after rise ${i - 1} (${JSON.stringify(r.liftTicks)})`).toBeGreaterThanOrEqual(LIFT_GAP);
      expect(r.faults, JSON.stringify(r.faults.slice(0, 6))).toEqual([]);
      expect(r.parkedExact, 'every jet came home and stands on its own parking point, level, facing its parked heading').toEqual([0, 1, 2, 3]);
      expect(clearHeightOf(field)).toBeGreaterThan(Math.max(...decks.objects[field]!.clearance.tall.map((t) => t.top)));
    }, 300_000);

    it(`${name}: no jet jumps. On the way home no step is longer than its top speed, a landing never starts with a longer step than the return ended on, and a jet leaving its pad accelerates from rest`, () => {
      const r = runSorties(field, unit, undefined, undefined, 0, true);
      expect(r.topSpeed, 'a jet in free flight travels this far a tick at most').toBeGreaterThan(0);
      // the close: from the 60-unit handover until the jet is on its column is at most CLOSE_TICKS (the old close took 29 to 101 ticks on these fields)
      expect(r.closeTicks.length, 'four landings').toBe(4);
      for (const c of r.closeTicks) expect(c, 'ticks from the handover to the column, each jet').toBeGreaterThanOrEqual(0);
      for (const c of r.closeTicks) expect(c, 'ticks from the handover to the column, each jet').toBeLessThanOrEqual(CLOSE_TICKS);
      expect(r.returnTicks, 'ticks from the return order until all four stand parked').toBeGreaterThanOrEqual(0);
      expect(r.returnTicks, 'ticks from the return order until all four stand parked').toBeLessThanOrEqual(RETURN_TICKS);
      const byJet = new Map<number, typeof r.moves>();
      for (const m of r.moves) byJet.set(m.id, [...(byJet.get(m.id) ?? []), m]);
      const worst: { returning: number; landingOverReturn: number; riseStep: number; leaveFirst: number; leaveSteps: number[] }[] = [];
      for (const ms of byJet.values()) {
        const ret = ms.filter((m) => m.state === 'returning');
        const lastReturn = ret.length === 0 ? 0 : ret[ret.length - 1]!.step;
        const landing = ms.filter((m) => m.state === 'landing');
        const landingMax = landing.length === 0 ? 0 : Math.max(...landing.map((m) => m.step));
        const rise = ms.findIndex((m) => m.state === 'takingOff');
        const riseSteps = rise < 0 ? [] : ms.slice(rise).filter((m) => m.state === 'takingOff').map((m) => m.step);
        const after = rise < 0 ? -1 : ms.findIndex((m, i) => i > rise && m.state !== 'takingOff');
        const leave = after < 0 ? [] : ms.slice(after, after + 10).map((m) => m.step);
        worst.push({
          returning: Math.max(0, ...ret.map((m) => m.step)),
          landingOverReturn: landingMax - lastReturn,
          riseStep: Math.max(0, ...riseSteps),
          leaveFirst: leave[0] ?? 0,
          leaveSteps: leave,
        });
      }
      expect(worst.length, 'four jets').toBe(4);
      for (const w of worst) {
        expect(w.returning, 'longest step on the way home, against the top speed').toBeLessThanOrEqual(r.topSpeed + 1e-9);
        expect(w.landingOverReturn, 'the landing starts no faster than the return ended (1e-3 a tick allows for the physics rounding its velocity)').toBeLessThanOrEqual(1e-3);
        expect(w.riseStep, 'no step while it is on its pad rising').toBe(0);
        expect(w.leaveFirst, 'leaving the pad starts from rest').toBeLessThan(0.2);
        for (let i = 1; i < w.leaveSteps.length; i++) expect(w.leaveSteps[i]!, 'and speeds up as it leaves').toBeGreaterThanOrEqual(w.leaveSteps[i - 1]! - 1e-9);
      }
    }, 300_000);
  }
});
