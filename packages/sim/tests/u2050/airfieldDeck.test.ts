// The 2050 airfield has a deck, and the aircraft rest on top of it (docs/plans/2050-generals-build.md section 7, slice F2).
// solar.io: "The airfields are huge. They take up a lot of space on the ground. The aircraft do not sit on top like they should. They go down to the ground like the airfield wasn't there."
// Before the change a parked aircraft stood at terrain height whatever the airfield's model looked like (the deck had no height the sim knew), and an airfield's footprint was 74 x 72 (Flight
// Deck) and 68 x 62 (Airstrip) against Zero Hour's 40 x 40. These tests run the committed 2050 rules and the real engine parts: an aircraft is made at the airfield, parks, takes off, flies
// away, returns for ammunition, lands and parks again, and its height is read at every tick.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { hasStatus } from '../../src/core/status';
import { empty, killedBy } from '../fixtures/airfieldRefill';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

/** The Zero Hour airfield's rules: the same airfield with every 2050 key taken out and the literal coordinates it had before the deck (the archetype's, copied from the Zero Hour fixture). */
const zeroHour = (f: RulesFiles): void => {
  const p = (x: number, y: number) => ({ x, y, z: 0 });
  for (const o of (f['objects'] as unknown as { entries: { components: { type: string; config: Record<string, unknown> }[] }[] }).entries) {
    for (const c of o.components) {
      if (c.type !== 'parkingPlace') continue;
      for (const k of ['refillStation', 'capacity', 'deckHeight', 'approachDist', 'padFlight']) delete c.config[k];
      c.config['heliPad'] = p(0, 0);
      c.config['runways'] = [{ start: p(-60, -30), end: p(60, -30) }, { start: p(-60, 30), end: p(60, 30) }];
      c.config['slots'] = [
        { hangar: p(-20, -10), parking: p(-30, -20), prep: p(-45, -30), runway: 0 },
        { hangar: p(20, -10), parking: p(30, -20), prep: p(-50, -30), runway: 0 },
        { hangar: p(-20, 10), parking: p(-30, 20), prep: p(-45, 30), runway: 1 },
        { hangar: p(20, 10), parking: p(30, 20), prep: p(-50, 30), runway: 1 },
      ];
    }
  }
};

interface Scene { w: U2050World; airfield: SimObject; unit: string; owner: number }

/** An airfield's footprint and deck height as the committed rules give them (the files the build compiles), so the test holds no second copy of the numbers. */
function rulesOf(id: string): { geometry: { majorRadius: number; minorRadius: number }; deckHeight: number } {
  const entries = loadU2050Files()['objects']!.entries as { id: string; geometry: { majorRadius: number; minorRadius: number }; components: { type: string; config: { deckHeight?: number } }[] }[];
  const e = entries.find((x) => x.id === id)!;
  return { geometry: e.geometry, deckHeight: e.components.find((c) => c.type === 'parkingPlace')!.config.deckHeight! };
}

const argent = (seed: number, edit?: (f: RulesFiles) => void): Scene => {
  const w = u2050World(seed, edit);
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, ARGENT, x, y);
  w.run(30);
  return { w, airfield: w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')!, unit: 'u2050.Shade', owner: ARGENT };
};

const kiln = (seed: number, edit?: (f: RulesFiles) => void): Scene => {
  const w = u2050World(seed, edit);
  for (const [t, x, y] of [['FusionFurnace', 300, 300], ['FusionFurnace', 400, 300], ['SupplyYard', 300, 500], ['Airstrip', 800, 800]] as const) w.make(`u2050.${t}`, KILN, x, y);
  w.run(30);
  return { w, airfield: w.world.objects().find((o) => o.template.id === 'u2050.Airstrip')!, unit: 'u2050.Flint', owner: KILN };
};

interface Sample { tick: number; z: number; x: number; y: number; layer: string; state: string | null; airborneFlag: boolean }

/**
 * One aircraft's whole sortie from one airfield, sampled every tick: made and taxied to its pad, parked, ordered away (taxi to the runway, take-off, climb), emptied of ammunition in the air so
 * it comes back (approach, landing, taxi), parked again and reloaded.
 */
function sortie(s: Scene): Sample[] {
  const { w, airfield, unit, owner } = s;
  w.world.enqueue({ type: 'train', player: owner, objects: [airfield.id], template: unit });
  w.run(1);
  const out: Sample[] = [];
  let phase = 0;
  let quiet = 0;
  for (let i = 0; i < 6000 && phase < 4; i++) {
    w.run(1);
    const a = w.world.objects().find((o) => o.template.id === unit && o.owner === owner);
    if (a === undefined) continue;
    const state = jetControlOf(a)!.currentFlightState();
    out.push({ tick: w.world.tick, z: a.pos.z, x: a.pos.x, y: a.pos.y, layer: a.layer, state, airborneFlag: a.slots.physics!.isAirborne() });
    const parked = state === null && a.layer === 'ground';
    if (phase === 0 && parked && ++quiet > 120) { w.world.enqueue({ type: 'move', player: owner, objects: [a.id], to: { x: 1400, y: 1400 } }); phase = 1; }
    else if (phase === 1 && a.layer === 'air' && a.pos.z > 80) { empty(a); phase = 2; quiet = 0; }
    // a 2050 pad jet comes down onto its own pad and parks there (`orient`); a runway jet taxis off the strip (`taxiFromLanding`, Zero Hour and the pinned runway)
    else if (phase === 2 && (state === 'taxiFromLanding' || state === 'orient')) phase = 3;
    // back on the deck after the landing: the first parked tick ends the sortie. A move order given before the first take-off can still be pending
    // when the ammunition runs out (the take-off's order is taken up at the first airborne tick on main and not in time on the new layout), so the
    // jet goes back up on it after the rearm; that is not what this sortie proves, the samples up to here are.
    else if (phase === 3 && parked) phase = 4;
  }
  expect(phase, 'the aircraft completed its sortie: parked, took off, came back and parked again').toBe(4);
  return out;
}

/** The landing glide may dip this far under the deck plane over the ground just before the footprint's edge, where the deck catches it (the Airstrip's: 0.32 at about 20 units before the edge, seed 5); nothing is drawn there, the ground is 7 below. */
const TOUCHDOWN_SLACK = 0.5;
const GROUNDED = new Set(['taxiFromHangar', 'taxiToTakeoff', 'taxiFromLanding', 'pauseBeforeTakeoff', 'takeoffAwait', 'orient', 'reload']);
/** The states a landed jet is in on the deck: `taxiFromLanding` (a runway jet, rolled off the strip), `orient` (a pad jet, down on its pad). */
const LANDED = new Set(['taxiFromLanding', 'orient']);

describe('a 2050 airfield has a deck and the aircraft rest on it', () => {
  // the ground-tick floor is 150 for both (2026-12-14): a pad jet never taxis, so its taxi ticks (the floors were 250 and 300, measured 291 and over 300) are gone; measured now 185 (Flight Deck) and 200 (Airstrip), of them 122 parked and 61 / 76 rearming
  for (const [name, make, id, minGround] of [['Flight Deck', argent, 'u2050.FlightDeck', 150], ['Airstrip', kiln, 'u2050.Airstrip', 150]] as const) {
    it(`${name}: made, parked, taxiing, taking off and landing, an aircraft is exactly on the deck, never in it, never dropping or jumping`, () => {
      const s = make(5);
      const { geometry, deckHeight } = rulesOf(id);
      const plane = s.airfield.pos.z + deckHeight;
      expect(plane).toBe(deckHeight); // flat map at height 0
      expect(s.airfield.geometry).toMatchObject({ majorRadius: geometry.majorRadius, minorRadius: geometry.minorRadius });
      const samples = sortie(s);
      const onGround = samples.filter((p) => p.state === null && p.layer === 'ground' || (p.state !== null && GROUNDED.has(p.state)));
      // a pad jet's ground time is its pad: just made (`orient`), parked, rearming after the landing, and parked again (`orient`); its taxi ticks, which the runway jets had, are gone
      const ticksIn = (st: string | null): number => onGround.filter((p) => p.state === st).length;
      expect(ticksIn(null), 'parked on the deck for the wait the sortie holds').toBeGreaterThan(120);
      expect(ticksIn('reload'), 'rearming on its pad after the landing').toBeGreaterThan(50);
      expect(ticksIn('orient'), 'turned to its parking heading when made and when landed').toBeGreaterThanOrEqual(2);
      expect(onGround.length).toBeGreaterThan(minGround);
      // the landing aircraft touches down within a fraction of a unit of the deck and settles at once: the first ticks of the taxi after it may be that much above
      const firstLanding = samples.findIndex((p) => p.state === 'landing');
      const touchdown = samples.slice(firstLanding).find((p) => LANDED.has(p.state!))!.tick;
      for (const p of onGround) {
        if (p.tick < touchdown + 15 && p.state !== null && LANDED.has(p.state)) expect(p.z - plane, `tick ${p.tick} touching down`).toBeLessThan(0.5);
        else expect(p.z, `tick ${p.tick} ${p.state}`).toBeCloseTo(plane, 6);
        expect(p.z, `tick ${p.tick} ${p.state}: never below the deck`).toBeGreaterThanOrEqual(plane - 1e-9);
        expect(p.airborneFlag, `tick ${p.tick} ${p.state}: standing on the deck is not flying`).toBe(false);
      }
      // take-off: the roll is on the deck, then it climbs away from it; landing: it comes down onto the deck and rolls out on it
      const roll = samples.filter((p) => p.state === 'takingOff' || p.state === 'landing');
      expect(roll.length).toBeGreaterThan(50);
      // a landing's last glide ticks may pass under the plane by a hair, outside the footprint, before the deck catches them; on the deck itself it never goes into it
      for (const p of roll) expect(p.z, `tick ${p.tick} ${p.state}: never below the deck`).toBeGreaterThanOrEqual(plane - TOUCHDOWN_SLACK);
      expect(roll.some((p) => p.state === 'takingOff' && Math.abs(p.z - plane) < 1e-9), 'the take-off starts on the deck').toBe(true);
      // a pad jet's landing ends in the tick it is set down on its pad: that tick is its first `orient` (a runway jet's last `landing` tick was already on the deck)
      expect(Math.abs(samples.slice(firstLanding).find((p) => LANDED.has(p.state!))!.z - plane), 'the landing ends on the deck').toBeLessThan(1e-9);
      // no drop and no jump: the height never changes by more than the climb and descent rate of the jets (about 4 a tick), on the way out and on the way back
      let worst = 0;
      for (let i = 1; i < samples.length; i++) worst = Math.max(worst, Math.abs(samples[i]!.z - samples[i - 1]!.z));
      expect(worst).toBeLessThan(4.5);
      // after the last landing it has nothing below the deck and stays on it
      expect(samples[samples.length - 1]!.z).toBeCloseTo(plane, 6);
    }, 120_000);
  }

  it('a Zero Hour airfield (the same airfield with the 2050 keys taken out) keeps its aircraft at terrain height, as before', () => {
    for (const make of [argent, kiln]) {
      const s = make(5, zeroHour);
      expect(s.airfield.template.parking?.deckHeight).toBeUndefined();
      const samples = sortie(s);
      const onGround = samples.filter((p) => p.state === null && p.layer === 'ground' || (p.state !== null && GROUNDED.has(p.state)));
      expect(onGround.length).toBeGreaterThan(400);
      for (const p of onGround) expect(p.z, `tick ${p.tick} ${p.state}`).toBe(0);
    }
  }, 240_000);

  it('the pads, runways and helipad of the built Flight Deck and Airstrip lie inside their footprints, on the deck plane', () => {
    // the footprint's half-length (majorRadius) bounds x and its half-width (minorRadius) bounds y, as the rules give them
    for (const [make, id] of [[argent, 'u2050.FlightDeck'], [kiln, 'u2050.Airstrip']] as const) {
      const { geometry: { majorRadius, minorRadius } } = rulesOf(id);
      const s = make(5);
      const def = s.airfield.template.parking!;
      expect(def.slots).toHaveLength(4);
      expect(def.deckHeight).toBeGreaterThan(0);
      const points = [...def.slots.flatMap((p) => [p.hangar, p.parking, p.prep]), ...def.runways.flatMap((r) => [r.start, r.end]), def.heliPad!];
      for (const p of points) {
        expect(Math.abs(p.x)).toBeLessThanOrEqual(majorRadius);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(minorRadius);
        expect(p.z).toBe(0); // on the plane: the plane's own height is `deckHeight`
      }
    }
  });

  it('when the airfield is destroyed the aircraft parked on its deck are destroyed with it, as at a Zero Hour airfield', () => {
    const s = argent(5);
    const { w, airfield } = s;
    w.world.enqueue({ type: 'train', player: ARGENT, objects: [airfield.id], template: s.unit });
    expect(w.until(() => w.world.objects().some((o) => o.template.id === s.unit && o.slots.physics !== undefined && jetControlOf(o)!.currentFlightState() === null && o.pos.x !== 800), 3000)).toBe(true);
    w.run(100);
    const jet = w.world.objects().find((o) => o.template.id === s.unit)!;
    expect(jet.pos.z).toBeCloseTo(rulesOf('u2050.FlightDeck').deckHeight, 6);
    w.world.kill(airfield.id, killedBy);
    w.run(40);
    const left = w.world.get(jet.id);
    expect(left === undefined || hasStatus(left.status, 'dying') || hasStatus(left.status, 'destroyed')).toBe(true);
  }, 60_000);
});
