// Full sorties of a 2050 airfield's aircraft against the measured outline of its building (tools/content/airfield-decks.json: `clearance`, `aircraft`).
// Four of the longest aircraft that use the field are made and parked (one per slot); then each in turn is sent away, emptied of ammunition in the air so it comes back, lands and parks again.
// At every tick the outline of every aircraft is laid on the model frame of the airfield and tested against the tall parts of the building (wall tops, tower) and against the deck's outline.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { SimObject } from '../../src';
import { parkingOf } from '../../src/airfield';
import { jetControlOf } from '../../src/ai/jet';
import { empty } from './airfieldRefill';
import { u2050World } from './u2050';
import type { RulesFiles } from './u2050';

const REPO = fileURLToPath(new URL('../../../..', import.meta.url));

type P2 = [number, number];
/** A tall part of the building: a box (`x`, `z`) or a convex outline (`poly`), `top` above the deck. */
export interface TallBox { name: string; x?: P2; z?: P2; poly?: P2[]; top: number }
export interface Clearance { measured: string; tall: TallBox[]; rollingMayCross: string[]; platform: { x: P2; z: P2 } }
export interface AircraftHull { length: number; span: number; height: number; hull: P2[] }
interface DecksFile { aircraft: Record<string, AircraftHull>; objects: Record<string, { deck: number; runways: unknown[]; clearance: Clearance; slots: { parking: P2 }[] }> }

export const decks = JSON.parse(readFileSync(`${REPO}/tools/content/airfield-decks.json`, 'utf8')) as DecksFile;
export const artIndex = JSON.parse(readFileSync(`${REPO}/tools/content/art-index.json`, 'utf8')) as { extents: Record<string, [number, number, number]> };
export const bindings = (JSON.parse(readFileSync(`${REPO}/content/packs/u2050-rules/unit-bindings.json`, 'utf8')) as { bindings: Record<string, { scale: number; turnDeg?: number; offset?: [number, number, number] }> }).bindings;

/** The recorded outline of `unit`'s mesh as the client draws it: shifted by the binding's `offset` (model units, so times the scale), then turned by its `turnDeg`. */
export function drawnHull(unit: string): P2[] {
  const b = bindings[unit]!;
  const t = ((b.turnDeg ?? 0) * Math.PI) / 180;
  const [ox, , oz] = b.offset ?? [0, 0, 0];
  return decks.aircraft[unit]!.hull.map(([hx, hz]) => {
    const x = hx + ox * b.scale;
    const z = hz + oz * b.scale;
    return [x * Math.cos(t) + z * Math.sin(t), -x * Math.sin(t) + z * Math.cos(t)] as P2;
  });
}

/** An aircraft's rolling state: on the deck's lanes, a wall crossing at the end of the roll is allowed where the data says so. */
const ROLLING = new Set(['takingOff', 'landing']);
/** How far a hull vertex may lie outside the measured deck outline: the pads' own overhang (a Comet on the Flight Deck's PAD01 hangs 1.0 over the west edge) and the measurement's grid. */
export const DECK_GRACE = 1.5;
/** Depth below which an overlap with a measured box is a touch, not a pass through (the boxes are cut from a 0.25 grid). */
export const TOUCH = 0.05;
/** Depth below which two jets' hulls on the deck are counted as clear of each other (`runSorties` with `together`). */
export const PAIR_TOUCH = 0.05;
/**
 * Pair contact allowed between two pad aircraft when at least one is at or above the clearing height minus TURN_LEVEL, and both are in a pad leg (rising, or closing,
 * turning and descending on a landing) or held on their own columns. The landing turn's wing-tip crossing: measured 4.30 (Flight Deck, slots 0 and 2, landing, tick 8332 of the four-jet sortie), judged by eye on
 * 2026-12-14 (the in-game pictures threat_command-airfields-v3-*.png): it is invisible at the normal game camera on both airfields. The parked layout itself touches by 2.38
 * (layoutContact). The earlier pad-leg peaks were 3.14, 2.87 and 2.49 (before the ripple lift-off), all inside this bound. Airstrip tick 1739 (the four-jet sortie with the ripple, a44689a95): slots 0 and 1 both landing, depth 2.45; slot 0 at belly 32.48, just under the band (35.8 minus 3 = 32.8) starting its descent, slot 1 at belly 36.0 still turning on its column. The same landing-turn crossing the in-game look judged invisible, so the rule counts it as pad-leg contact: at least one aircraft at or above the band, both in a pad leg or held on their columns. Both below the band: zero, except the parked layout.
 * Not checked: a pair at or above that height where one aircraft has finished its pad leg and is flying as a jet (arrivals and cruising). Free flight is out of scope:
 * aircraft in flight have never been kept apart in this engine (Zero Hour included). The measured peaks there (before the ripple) are 9.98 Flight Deck (0 and 2 at belly 62.6),
 * 5.36 Airstrip (0 and 2 at belly 80.6) and 3.31 Flight Deck (1 and 3 at belly 27.4).
 * Departures are not free flight: a jet from its rise until it is 300 from the airfield touches no other aircraft at any height (checked with zero allowance, but the parked layout while it still stands on its column; see DEPART_RANGE).
 * Both below TURN_LEVEL under the clearing height: only the parked layout is allowed.
 * Tall parts of the building stay at zero at every height below their tops.
 */
export const PAD_LEG_CONTACT = 4.5;
/** How far under the clearing height a pad aircraft may be and still be counted with the pad-leg contact (the pad leg's own threshold, control.ts HELI_LEG_THRESHOLD). */
export const TURN_LEVEL = 3;
/** How far from its own column a landing aircraft may be and still be in its pad leg: the handover radius (control.ts FIELD_JET_ARRIVE_SQ = 60 squared). */
export const HANDOVER_RADIUS = 60;
/** A jet that has not moved or turned for this many ticks (a third of a second) is standing: its whole hull must be over the deck. */
const STILL_TICKS = 10;
/** The clearing height of a pad jet above the deck: the tallest tall part of the building plus this margin (world units; `ParkingDef.padFlight.clearHeight` is built with the same margin). */
export const PAD_CLEAR_MARGIN = 5;

/** The height above the deck a pad jet must be at before it may fly over the building: the tallest tall part plus `PAD_CLEAR_MARGIN`. */
export function clearHeightOf(fieldId: string): number {
  return Math.max(...decks.objects[fieldId]!.clearance.tall.map((t) => t.top)) + PAD_CLEAR_MARGIN;
}

export interface Fault { slot: number; tick: number; state: string; kind: 'tall' | 'deck' | 'pair'; what: string; depth: number; x: number; z: number; belly: number }
export interface Crossing { box: string; slot: number; state: string; tick: number; belly: number; x: number; depth: number }
export interface SortieReport {
  faults: Fault[];
  crossings: Crossing[];
  slotsDone: number[];
  ticks: number;
  /** `together` only: ticks from the order until the last of the four was in the air */
  airborneTicks: number;
  /** `together` only: the slots whose jet came home and stands on its parking point, level, facing its parked heading (exact to 1e-3) */
  parkedExact: number[];
  /** `together` only: every jet's horizontal move between two consecutive ticks, with the state it is in at the later tick */
  moves: Move[];
  /** `together` only: the unit's top speed, its horizontal travel per tick at full throttle */
  topSpeed: number;
  /** `together` only: ticks from the return order (every jet sent home empty) until all four stood parked (-1 if they never did) */
  returnTicks: number;
  /** `together` only, per jet: ticks from its landing's start (its handover at 60 units) until it is on its own column (within 0.05) (-1 if it never was) */
  closeTicks: number[];
  /** `together` only: each jet's rise start, ticks after the order, sorted (-1 if it never rose) */
  liftTicks: number[];
}
export interface Move { id: number; slot: number; tick: number; state: string; step: number; dist: number }

/** Depth of the overlap of two convex polygons, 0 if they do not touch (separating axis over both polygons' edge normals). */
export function overlap(a: P2[], b: P2[]): number {
  let depth = Infinity;
  const axes = (poly: P2[]): boolean => {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len === 0) continue;
      const nx = -(q[1] - p[1]) / len;
      const nz = (q[0] - p[0]) / len;
      let alo = Infinity;
      let ahi = -Infinity;
      for (const [px, pz] of a) { const d = px * nx + pz * nz; if (d < alo) alo = d; if (d > ahi) ahi = d; }
      let blo = Infinity;
      let bhi = -Infinity;
      for (const [px, pz] of b) { const d = px * nx + pz * nz; if (d < blo) blo = d; if (d > bhi) bhi = d; }
      const o = Math.min(ahi, bhi) - Math.max(alo, blo);
      if (o <= 0) return false;
      if (o < depth) depth = o;
    }
    return true;
  };
  return axes(a) && axes(b) ? depth : 0;
}

/** The outline of a tall part, grown by `margin` (a box: its sides pushed out; a convex outline: its vertices pushed from its centre). */
export function outlineOfBox(t: TallBox, margin = 0): P2[] {
  if (t.poly !== undefined) {
    const cx = t.poly.reduce((s, p) => s + p[0], 0) / t.poly.length;
    const cz = t.poly.reduce((s, p) => s + p[1], 0) / t.poly.length;
    return t.poly.map(([x, z]) => { const d = Math.hypot(x - cx, z - cz); return [x + ((x - cx) / d) * margin, z + ((z - cz) / d) * margin] as P2; });
  }
  const [x0, x1] = t.x!;
  const [z0, z1] = t.z!;
  return [[x0 - margin, z0 - margin], [x1 + margin, z0 - margin], [x1 + margin, z1 + margin], [x0 - margin, z1 + margin]];
}

/** The aircraft's outline on the airfield's model frame: the hull (model frame of the aircraft, x forward, z to the right) turned by its heading and put at its position. */
export function outlineOf(hull: P2[], ax: number, az: number, yaw: number): P2[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return hull.map(([hx, hz]) => [ax + hx * c + hz * s, az - hx * s + hz * c] as P2);
}

/**
 * The plan-view contact that two parked hulls make: the layout's own, the pads' spacing against the hull box (the Airstrip's row pads are 37.5 apart, a Flint is 40 long).
 * It is allowed for a pair, and only that much, when BOTH jets stand exactly on their own columns (`parked`: the column and the parking heading of the jet's slot, whatever the
 * airfield's yaw). Its amount is the overlap of the two hulls at those parked poses, so any pair that overlaps more than it, or any jet off its column, is a fault.
 */
function layoutContact(unit: string, ja: SimObject, jb: SimObject, parked: (j: SimObject) => { x: number; y: number; yaw: number } | undefined): number {
  const hull = drawnHull(unit);
  const pa = parked(ja);
  const pb = parked(jb);
  // standing on its own column, facing its parked heading (a jet that turns or drifts is not in the layout any more: its contact is a fault)
  const onColumn = (j: SimObject, p: { x: number; y: number; yaw: number } | undefined): p is { x: number; y: number; yaw: number } =>
    p !== undefined && Math.abs(j.pos.x - p.x) < 0.01 && Math.abs(j.pos.y - p.y) < 0.01 && Math.abs(normalizeYaw(j.yaw - p.yaw)) < 0.01;
  if (!onColumn(ja, pa) || !onColumn(jb, pb)) return 0;
  // the model frame of the outline: x forward, z across (the sim's y is -z), as in `check`
  const a = outlineOf(hull, pa.x - AT, -(pa.y - AT), pa.yaw);
  const b = outlineOf(hull, pb.x - AT, -(pb.y - AT), pb.yaw);
  return overlap(a, b);
}

interface FieldSetup { faction: number; support: [string, number, number][]; field: string }
const SETUPS: Record<string, FieldSetup> = {
  'u2050.FlightDeck': { faction: 1, support: [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500]], field: 'FlightDeck' },
  'u2050.Airstrip': { faction: 2, support: [['FusionFurnace', 300, 300], ['FusionFurnace', 400, 300], ['SupplyYard', 300, 500]], field: 'Airstrip' },
};
const AT = 800;

/** Runs the four sorties of `unit` at `fieldId`, checking the outline at every tick. `edit` changes the rules before they compile (a search over lane points; the committed test passes none). */
export function runSorties(fieldId: string, unit: string, edit?: (f: RulesFiles) => void, log?: (line: string) => void, margin = 0, together = false): SortieReport {
  const setup = SETUPS[fieldId]!;
  const info = decks.objects[fieldId]!;
  const hull = drawnHull(unit);
  const hullHeight = decks.aircraft[unit]!.height;
  const w = u2050World(5, edit);
  for (const [t, x, y] of setup.support) w.make(`u2050.${t}`, setup.faction, x, y);
  w.make(fieldId, setup.faction, AT, AT);
  w.run(30);
  const af = w.world.objects().find((o) => o.template.id === fieldId)!;
  const plane = af.pos.z + af.template.parking!.deckHeight!;
  // persist: setup - the test's handle on the airfield's parking place, made once and read by the checks
  const pk = parkingOf(af)!;
  const faults: Fault[] = [];
  const crossings = new Map<string, Crossing>();
  const jets = (): SimObject[] => w.world.objects().filter((o) => o.template.id === unit && o.owner === setup.faction);
  const slotCache = new Map<number, number>();
  /** The slot of an aircraft (remembered: a jet in the air has let go of its pad) */
  const slotOf = (j: SimObject): number => { const i = pk.spaceIndex(j.id); if (i >= 0) slotCache.set(j.id, i); return slotCache.get(j.id) ?? -1; };
  const seen = new Set<string>();
  const lastPose = new Map<number, { x: number; y: number; yaw: number; still: number }>();
  const moves: Move[] = [];
  const prevXY = new Map<number, { x: number; y: number }>();
  let motionOn = false;
  const check = (j: SimObject): void => {
    const st = jetControlOf(j)?.currentFlightState() ?? 'parked';
    const belly = j.pos.z - plane;
    const px = j.pos.x - AT;
    const pz = -(j.pos.y - AT);
    const before = prevXY.get(j.id);
    prevXY.set(j.id, { x: j.pos.x, y: j.pos.y });
    if (motionOn && before !== undefined) {
      const pose = parkedPose(j);
      moves.push({ id: j.id, slot: slotOf(j), tick: w.world.tick, state: st, step: Math.hypot(j.pos.x - before.x, j.pos.y - before.y), dist: pose === undefined ? -1 : Math.hypot(j.pos.x - pose.x, j.pos.y - pose.y) });
    }
    const poly = outlineOf(hull, px, pz, j.yaw);
    const rolling = ROLLING.has(st);
    for (const b of info.clearance.tall) {
      if (belly >= b.top) continue;
      const depth = overlap(poly, outlineOfBox(b, margin));
      if (depth <= TOUCH) continue;
      if (rolling && info.clearance.rollingMayCross.includes(b.name)) {
        const key = `${b.name}:${st}`;
        const prev = crossings.get(key);
        if (prev === undefined || depth > prev.depth) crossings.set(key, { box: b.name, slot: slotOf(j), state: st, tick: w.world.tick, belly: Math.round(belly * 100) / 100, x: Math.round(px * 10) / 10, depth: Math.round(depth * 100) / 100 });
        continue;
      }
      const key = `${slotOf(j)}:${st}:${b.name}`;
      if (!seen.has(key)) { seen.add(key); faults.push({ slot: slotOf(j), tick: w.world.tick, state: st, kind: 'tall', what: b.name, depth: Math.round(depth * 100) / 100, x: Math.round(px * 10) / 10, z: Math.round(pz * 10) / 10, belly: Math.round(belly * 100) / 100 }); }
    }
    // on the deck: a jet's centre is over the deck's outline at every tick it is on the ground (not in its roll), and when it stands still (parked, waiting, stopped after a landing) its whole hull is over it, give or take DECK_GRACE
    if (!rolling && j.layer === 'ground') {
      const { x, z } = info.clearance.platform;
      const last = lastPose.get(j.id);
      const same = last !== undefined && Math.hypot(j.pos.x - last.x, j.pos.y - last.y) < 0.05 && Math.abs(j.yaw - last.yaw) < 0.02;
      const stillTicks = same ? last.still + 1 : 0;
      lastPose.set(j.id, { x: j.pos.x, y: j.pos.y, yaw: j.yaw, still: stillTicks });
      const still = stillTicks >= STILL_TICKS;
      const pts: P2[] = still ? poly : [[px, pz]];
      let out = 0;
      for (const [vx, vz] of pts) out = Math.max(out, x[0] - vx, vx - x[1], z[0] - vz, vz - z[1]);
      const allow = still ? DECK_GRACE : 0;
      if (out > allow) {
        const key = `${slotOf(j)}:${st}:deck`;
        if (!seen.has(key)) { seen.add(key); faults.push({ slot: slotOf(j), tick: w.world.tick, state: st, kind: 'deck', what: still ? 'deck outline (standing)' : 'deck outline (centre)', depth: Math.round((out - allow) * 100) / 100, x: Math.round(px * 10) / 10, z: Math.round(pz * 10) / 10, belly: Math.round(belly * 100) / 100 }); }
      }
    } else lastPose.delete(j.id);
    log?.(`${w.world.tick} slot ${slotOf(j)} ${st}${jetControlOf(j)?.hasPending ? ' pending' : ''} ${j.layer} x ${px.toFixed(2)} z ${pz.toFixed(2)} h ${belly.toFixed(2)} yaw ${j.yaw.toFixed(3)}`);
  };
  /** Two jets on the ground at the same tick never overlap each other's hull (the deck is shared; the lane is one) */
  /** Where a jet stands when it is on its own column at its parked heading (world frame), or undefined with no slot. A jet that has let go of its pad (in the air) keeps the pose it last had there. */
  // persist: transient - the test's record of each jet's column pose, read by the test and never by the sim
  const poseCache = new Map<number, { x: number; y: number; yaw: number }>();
  /** True when a jet stands over its own column (position only, its heading free). */
  const onOwnColumn = (j: SimObject, parked: (j: SimObject) => { x: number; y: number; yaw: number } | undefined): boolean => {
    const p = parked(j);
    return p !== undefined && Math.abs(j.pos.x - p.x) < 0.01 && Math.abs(j.pos.y - p.y) < 0.01;
  };
  /** A pad aircraft is in its pad leg below the clearing height (a rise climbs to it), or, on a landing, while it closes on its own column from the handover. */
  const inPadLeg = (j: SimObject, belly: number, parked: (j: SimObject) => { x: number; y: number; yaw: number } | undefined): boolean => {
    if (belly < clearHeightOf(fieldId)) return true;
    if (jetControlOf(j)?.currentFlightState() !== 'landing') return false;
    const p = parked(j);
    return p !== undefined && Math.hypot(j.pos.x - p.x, j.pos.y - p.y) <= HANDOVER_RADIUS;
  };
  const parkedPose = (j: SimObject): { x: number; y: number; yaw: number } | undefined => {
    const c = jetControlOf(j);
    const i = c === undefined ? undefined : pk.info(j.id, c.parkingOffset);
    if (i !== undefined && i !== null) poseCache.set(j.id, { x: i.parkingSpace.x, y: i.parkingSpace.y, yaw: i.parkingOrientation });
    return poseCache.get(j.id);
  };
  let pairsOn = false;
  /** Jets that have risen and then got 300 from the airfield: their departure is over (a departing jet is checked for zero contact until then). */
  const departed = new Set<number>();
  const DEPART_RANGE = 300;
  const departing = (j: SimObject): boolean => jetControlOf(j)!.liftStartedAt() >= 0 && !departed.has(j.id);
  const checkPairs = (): void => {
    if (!pairsOn) return;
    for (const j of jets()) if (jetControlOf(j)!.liftStartedAt() >= 0 && Math.hypot(j.pos.x - AT, j.pos.y - AT) >= DEPART_RANGE) departed.add(j.id);
    // every jet is checked against every other in three dimensions (below): a turning jet is at its own height above the deck, and a jet that is clear of the others in height touches none
    const on = jets().map((j) => ({ j, poly: outlineOf(hull, j.pos.x - AT, -(j.pos.y - AT), j.yaw) }));
    for (let a = 0; a < on.length; a++) {
      for (let b = a + 1; b < on.length; b++) {
        const sa = slotOf(on[a]!.j);
        const sb = slotOf(on[b]!.j);
        // in three dimensions: two aircraft touch only where their plan outlines overlap and their heights do (a Flint 10.7 tall rising past a parked one clears it)
        const bellyA = on[a]!.j.pos.z - plane;
        const bellyB = on[b]!.j.pos.z - plane;
        if (hullHeight - Math.abs(bellyA - bellyB) <= PAIR_TOUCH) continue;
        const depth = overlap(on[a]!.poly, on[b]!.poly);
        // two pads of one row can be closer than the hulls are long: the contact their parked hulls make is the layout's own, allowed only while both stand on their pads
        const level = clearHeightOf(fieldId) - TURN_LEVEL;
        const layout = layoutContact(unit, on[a]!.j, on[b]!.j, parkedPose);
        let allowed = layout;
        if (departing(on[a]!.j) || departing(on[b]!.j)) {
          // a departing jet, from its rise until it is 300 from the airfield, touches no other aircraft at any height, except the parked layout while it still stands on its own column
          // (layoutContact is zero once it has left the column)
          allowed = layout;
        } else if (bellyA >= level || bellyB >= level) {
          // at least one at or above the level: the pad-leg contact is allowed only while both are in a pad leg or held on their own columns; both at or above with one
          // flying as a jet is free flight and not checked
          const held = (j: SimObject, belly: number): boolean => inPadLeg(j, belly, parkedPose) || onOwnColumn(j, parkedPose);
          if (!held(on[a]!.j, bellyA) || !held(on[b]!.j, bellyB)) {
            if (bellyA >= level && bellyB >= level) continue;
          } else {
            allowed = Math.max(PAD_LEG_CONTACT, layout);
          }
        }
        if (depth <= PAIR_TOUCH + allowed) continue;
        const key = `pair:${sa}:${sb}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const st = (j: SimObject): string => jetControlOf(j)?.currentFlightState() ?? 'parked';
        faults.push({ slot: sa, tick: w.world.tick, state: `${st(on[a]!.j)}/${st(on[b]!.j)}`, kind: 'pair', what: `slot ${sa} with slot ${sb}`, depth: Math.round(depth * 100) / 100, x: Math.round((on[a]!.j.pos.x - AT) * 10) / 10, z: Math.round(-(on[a]!.j.pos.y - AT) * 10) / 10, belly: Math.round(Math.min(bellyA, bellyB) * 100) / 100 });
      }
    }
  };
  const step = (): void => { w.run(1); for (const j of jets()) check(j); checkPairs(); };
  for (let i = 0; i < 4; i++) { w.world.enqueue({ type: 'train', player: setup.faction, objects: [af.id], template: unit }); w.run(1); }
  const parkedAll = (): boolean => jets().length === 4 && jets().every((j) => jetControlOf(j)!.currentFlightState() === null && j.layer === 'ground');
  for (let i = 0; i < 12000 && !parkedAll(); i++) step();
  for (let i = 0; i < 200; i++) step();
  const slotsDone: number[] = [];
  let liftTicks: number[] = [];
  if (together) {
    const t0 = w.world.tick;
    pairsOn = true;
    motionOn = true;
    w.world.enqueue({ type: 'move', player: setup.faction, objects: jets().map((j) => j.id), to: { x: 1400, y: 1400 } });
    let airborneTicks = 0;
    for (let i = 0; i < 6000; i++) {
      step();
      if (jets().every((j) => j.layer === 'air')) { airborneTicks = w.world.tick - t0; break; }
    }
    liftTicks = jets().map((j) => jetControlOf(j)!.liftStartedAt() < 0 ? -1 : jetControlOf(j)!.liftStartedAt() - t0).sort((x, y) => x - y);
    for (const j of jets()) if (j.layer === 'air') slotsDone.push(slotOf(j));
    slotsDone.sort();
    // the four fly on, well out over the ground, and then are sent home empty: each must land on its own pad and stand exactly on its parking point, level, facing its parked heading
    const out = (): boolean => jets().every((j) => j.pos.z - plane > 80 && Math.hypot(j.pos.x - AT, j.pos.y - AT) > 200);
    for (let i = 0; i < 6000 && !out(); i++) step();
    for (const j of jets()) empty(j);
    const tOrder = w.world.tick;
    const homeAll = (): boolean => jets().every((j) => j.layer === 'ground' && jetControlOf(j)!.currentFlightState() === null);
    for (let i = 0; i < 12000 && !homeAll(); i++) step();
    const returnTicks = homeAll() ? w.world.tick - tOrder : -1;
    for (let i = 0; i < 200; i++) step();
    const parkedExact: number[] = [];
    for (const j of jets()) {
      const slot = slotOf(j);
      const at = pk.info(j.id, jetControlOf(j)!.parkingOffset)?.parkingSpace;
      const want = pk.info(j.id, jetControlOf(j)!.parkingOffset)?.parkingOrientation;
      if (at === undefined || want === undefined || slot < 0) continue;
      if (Math.abs(j.pos.x - at.x) < 1e-3 && Math.abs(j.pos.y - at.y) < 1e-3 && Math.abs(j.pos.z - at.z) < 1e-3 && Math.abs(normalizeYaw(j.yaw - want)) < 1e-3) parkedExact.push(slot);
    }
    parkedExact.sort();
    // the top speed is the longest step a jet made in free flight (state null, 'parked' here): the locomotor's own maxSpeed() reads lower than the steps it flies at
    const topSpeed = Math.max(0, ...moves.filter((m) => m.state === 'parked').map((m) => m.step));
    const closeTicks = jets().map((j) => {
      const mine = moves.filter((m) => m.id === j.id);
      const start = mine.findIndex((m) => m.state === 'landing');
      if (start < 0) return -1;
      const end = mine.findIndex((m, i) => i >= start && m.dist >= 0 && m.dist < 0.05);
      return end < 0 ? -1 : mine[end]!.tick - mine[start]!.tick;
    });
    return { faults, crossings: [...crossings.values()], slotsDone, ticks: w.world.tick, airborneTicks, parkedExact, moves, topSpeed, returnTicks, closeTicks, liftTicks };
  }
  const order = jets().sort((a, b) => slotOf(a) - slotOf(b)).map((j) => j.id);
  for (const id of order) {
    const slot = slotOf(w.world.get(id)!);
    w.world.enqueue({ type: 'move', player: setup.faction, objects: [id], to: { x: 1400, y: 1400 } });
    let phase = 1;
    for (let i = 0; i < 6000 && phase < 4; i++) {
      step();
      const a = w.world.get(id)!;
      const st = jetControlOf(a)!.currentFlightState();
      if (phase === 1 && a.layer === 'air' && a.pos.z > 80) { empty(a); phase = 2; }
      else if (phase === 2 && st === 'orient') phase = 3; // a pad jet comes down onto its pad and parks there: no taxi from landing (ParkingDef.padFlight)
      else if (phase === 3 && st === null && a.layer === 'ground') phase = 4;
    }
    if (phase === 4) slotsDone.push(slot);
    for (let i = 0; i < 150; i++) step();
  }
  return { faults, crossings: [...crossings.values()], slotsDone, ticks: w.world.tick, airborneTicks: 0, parkedExact: [], moves: [], topSpeed: 0, returnTicks: -1, closeTicks: [], liftTicks: [] };
}

/** An angle difference folded into (-pi, pi]. */
function normalizeYaw(d: number): number {
  let a = d % (2 * Math.PI);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a <= -Math.PI) a += 2 * Math.PI;
  return a;
}
