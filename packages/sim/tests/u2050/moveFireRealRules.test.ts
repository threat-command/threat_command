// 2050 rule F on the committed rules (solar.io: "Units walk away under fire"): the two halves of the fix, the `main` turret slot of the 12 vehicles (content/packs/u2050-rules) and the sim's fire-while-moving
// rule (ai/states/moveFire.ts), played together. No rules file is edited anywhere here, no test-local turret row: moveFire.test.ts proves the rule on a turret it grants itself, this file proves it on
// the turrets the game ships. Real engine parts, flat map; the numbers are written out, never derived from the rules. A victim is healed every tick so it outlives the whole pass.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

type Shot = Extract<SimEvent, { type: 'weaponFired' }>;

interface Scene {
  /** The vehicle that drives; owned by Argent whatever its template's faction. */
  template?: string;
  /** What stands beside the road, owned by Kiln: `[template, lateral offset from the road]`, midway along it. */
  foe?: [string, number];
  /** An armed foe is ordered to attack the driver. */
  foeAttacks?: boolean;
  retaliation?: boolean;
  computer?: boolean;
  /** Road length from (100, 150) along +x. */
  length?: number;
  ticks?: number;
  /** Keep the foe alive (default true). */
  heal?: boolean;
}

interface Run {
  w: U2050World;
  driver: SimObject;
  foe: SimObject | undefined;
  /** Position and hull yaw of the driver after each tick. */
  track: string[];
  xs: number[];
  states: string[];
  shots: Shot[];
  /** Tick (1-based, as `track` counts) of each shot. */
  shotTicks: number[];
  end: Vec;
}
type Vec = { x: number; y: number };

const FROM = { x: 100, y: 150 };

function drive(scene: Scene = {}): Run {
  const w = u2050World(1);
  if (scene.computer === true) w.world.players[ARGENT]!.type = 'computer';
  else if (scene.retaliation !== false) w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
  const length = scene.length ?? 600;
  const to = { x: FROM.x + length, y: FROM.y };
  const driver = w.make(scene.template ?? 'u2050.Sabre', ARGENT, FROM.x, FROM.y);
  const foe = scene.foe === undefined ? undefined : w.make(scene.foe[0], KILN, FROM.x + length / 2, FROM.y + scene.foe[1]);
  if (foe !== undefined && scene.foeAttacks === true) w.world.enqueue({ type: 'attackObject', player: KILN, objects: [foe.id], target: driver.id });
  w.world.enqueue({ type: 'move', player: ARGENT, objects: [driver.id], to }, scene.computer === true ? 'ai' : 'player');
  const track: string[] = [];
  const xs: number[] = [];
  const states: string[] = [];
  const shots: Shot[] = [];
  const shotTicks: number[] = [];
  for (let i = 0; i < (scene.ticks ?? 600); i++) {
    for (const e of w.run(1)) {
      if (e.type === 'weaponFired' && e.source === driver.id) {
        shots.push(e);
        shotTicks.push(i + 1);
      }
    }
    if (foe !== undefined && scene.heal !== false) foe.slots.body?.heal(foe.slots.body.maxHealth);
    track.push(`${driver.pos.x.toFixed(4)},${driver.pos.y.toFixed(4)},${driver.yaw.toFixed(5)}`);
    xs.push(driver.pos.x);
    states.push(driver.slots.ai!.stateName());
  }
  return { w, driver, foe, track, xs, states, shots, shotTicks, end: { x: driver.pos.x, y: driver.pos.y } };
}

/** The shots the driver fired while its AI was still on the move (once the move is over an idle unit shoots what it likes, as it always did). */
const onMove = (r: Run): Shot[] => r.shots.filter((_, i) => r.states[r.shotTicks[i]! - 1] === 'moveTo');

const firedAt = (r: Run): boolean => r.foe !== undefined && r.shots.length > 0 && r.shots.every((s) => s.target.kind === 'object' && s.target.id === r.foe!.id);

describe('rule F on the committed rules: a person\'s Sabre on a move', () => {
  const FOE: [string, number] = ['u2050.Hauler', 60];

  it('Retaliation on: fires at an enemy in reach while it drives, and its position and hull yaw match the same move with the enemy unable to be shot, tick for tick', () => {
    const quiet = drive({ foe: FOE, retaliation: false }); // the same enemy, the same road: nothing may shoot it
    expect(quiet.shots).toHaveLength(0);
    const alone = drive({});
    const shooting = drive({ foe: FOE });
    expect(onMove(shooting).length).toBeGreaterThanOrEqual(3); // Coilgun every 1.6 s; the Hauler is in its 180 reach for about 6 s of the drive
    expect(firedAt(shooting)).toBe(true);
    expect(shooting.track).toEqual(quiet.track);
    expect(shooting.track).toEqual(alone.track); // and neither the shots nor the Hauler's presence changed the road
    expect(Math.abs(shooting.end.x - 700)).toBeLessThan(5); // it got there (arrival is within the close-enough distance)
    expect(shooting.states.slice(0, 300).every((s) => s === 'moveTo')).toBe(true); // never left the move while it shot
    expect(shooting.states[599]).toBe('idle');
  });

  it('Retaliation off: no shot, the same road', () => {
    const r = drive({ foe: FOE, retaliation: false });
    expect(r.shots).toHaveLength(0);
    expect(r.track).toEqual(drive({}).track);
  });

  it('the hull is never turned toward the victim: only the turret turns (a victim 60 off a road along +x leaves the hull at yaw 0 and the turret a quarter turn out)', () => {
    const r = drive({ foe: FOE, ticks: 150 }); // the Hauler is abeam at about tick 120
    expect(r.shots.length).toBeGreaterThanOrEqual(1);
    expect(r.driver.yaw).toBeCloseTo(0, 5);
    expect(Math.abs((r.driver.slots.turrets as { yaw: readonly number[] }).yaw[0]!)).toBeGreaterThan(1);
  });
});

describe('rule F on the committed rules: the Hail', () => {
  it('its gun is fused to the hull: on the same move past the same enemy it fires nothing and drives the same road', () => {
    const r = drive({ template: 'u2050.Hail', foe: ['u2050.Hauler', 60], length: 600 });
    expect(r.shots).toHaveLength(0);
    expect(r.track).toEqual(drive({ template: 'u2050.Hail', length: 600 }).track);
    expect(Math.abs(r.end.x - 700)).toBeLessThan(5);
  });
});

describe('rule F on the committed rules: the computer\'s Sabre on a move that is hit', () => {
  // Design (ai/retaliate.ts `mayFightBackBusy`, solar.io 2026-11-07): a person's move is obeyed under fire, every move of the skirmish AI is not: a computer's unit that is hit while it drives stops, fights the
  // shooter from where it stands, and goes on with the move when the shooter is gone. Rule F is for a person's order and does not touch it: the computer's Sabre does not shoot from its move.
  it('hit on its move it stops where it stands, fires back at the shooter only, and drives on to the end of its road once the shooter is dead', () => {
    const r = drive({ computer: true, foe: ['u2050.Ram', 60], foeAttacks: true, heal: false, ticks: 900 });
    const ram = r.foe!;
    expect(firedAt(r)).toBe(true);
    // it left its move for a fight: some stretch of attackObject, and while it lasted the Sabre stood still, hull yaw unchanged
    const fightFrom = r.states.indexOf('attackObject');
    expect(fightFrom).toBeGreaterThan(0);
    const fightTo = r.states.indexOf('moveTo', fightFrom);
    expect(fightTo).toBeGreaterThan(fightFrom + 60); // a real fight, not a flicker
    const settled = fightFrom + 30; // the hull brakes for a few ticks after the order is dropped; after that it stands
    for (let i = settled; i < fightTo; i++) expect(r.xs[i]).toBe(r.xs[settled]);
    expect(r.xs[fightTo - 1] - r.xs[fightFrom]).toBeLessThan(5);
    expect(r.xs[fightFrom]).toBeLessThan(260); // it stopped soon after the Ram first hit it, well short of the Ram abeam at 400
    // no shot before the fight began: the move itself fired nothing (rule F is for a person's order)
    expect(r.shotTicks.every((t) => t > fightFrom)).toBe(true);
    // the Ram died of it, and the move was then resumed and finished
    expect(r.w.world.get(ram.id)).toBeUndefined();
    expect(Math.abs(r.end.x - 700)).toBeLessThan(5);
    expect(r.states[899]).toBe('idle');
  });

  it('the same hit on a person\'s Sabre (Retaliation on) changes nothing about its road: it fires back from the move and drives on', () => {
    const alone = drive({ ticks: 600 });
    const r = drive({ foe: ['u2050.Ram', 60], foeAttacks: true, ticks: 600 });
    expect(onMove(r).length).toBeGreaterThanOrEqual(3); // from the move, not after it
    expect(firedAt(r)).toBe(true);
    expect(r.track).toEqual(alone.track);
  });
});

/**
 * The 12 turreted vehicles (the Pyre is not one: its long gun tube is part of its hull mesh and it fires from a halt): [template, speed (units a second, as shipped), lateral offset of the victim, the victim, road length]. The victim is unarmed (it cannot hit back or block a road) and inside
 * the weapon's reach for a good part of the drive: the Brand's flamer reaches 55 and the Ember's mortar has a minimum range (120), hence the offsets. The Lumen's weapon only
 * hits aircraft, so its victim is an unarmed Ferry (an aircraft).
 */
const HAULER = 'u2050.Hauler';
const FERRY = 'u2050.Ferry';
const TWELVE: [string, number, number, string, number][] = [
  ['u2050.Sabre', 58, 60, HAULER, 600],
  ['u2050.Anvil', 36, 60, HAULER, 360],
  ['u2050.Vigil', 36, 60, HAULER, 360],
  ['u2050.Dart', 70, 60, HAULER, 600],
  ['u2050.Rattler', 58, 60, HAULER, 600],
  ['u2050.Ram', 50, 60, HAULER, 600],
  ['u2050.Ember', 36, 100, HAULER, 360],
  ['u2050.Lumen', 50, 60, FERRY, 600],
  ['u2050.Magpie', 50, 60, HAULER, 600],
  ['u2050.Skitter', 70, 60, HAULER, 600],
  ['u2050.Brand', 50, 25, HAULER, 600],
  ['u2050.Thresher', 50, 60, HAULER, 600],
];

describe('rule F on the committed rules: all 12 turreted vehicles, a person\'s move past an enemy their weapon can hit', () => {
  it('is the list the rules carry: 12 vehicles, and neither the Hail nor the Pyre is one of them', () => {
    expect(new Set(TWELVE.map((t) => t[0])).size).toBe(12);
    const w = u2050World(1);
    for (const [template] of TWELVE) expect((w.make(template, ARGENT, 500, 500).slots.turrets as object | undefined) !== undefined, template).toBe(true);
    expect(w.make('u2050.Hail', ARGENT, 600, 500).slots.turrets).toBeUndefined();
    expect(w.make('u2050.Pyre', ARGENT, 650, 500).slots.turrets).toBeUndefined();
  });

  it.each(TWELVE)('%s fires at the enemy while it drives and never leaves its road', (template, speed, lateral, foeTemplate, length) => {
    const ticks = Math.ceil((length / speed) * 30) + 120;
    const quiet = drive({ template, foe: [foeTemplate, lateral], retaliation: false, length, ticks });
    expect(onMove(quiet), `${template} fired on its move with Retaliation off`).toHaveLength(0);
    const r = drive({ template, foe: [foeTemplate, lateral], length, ticks });
    expect(onMove(r).length, `${template} fired at the enemy in reach while it drove`).toBeGreaterThanOrEqual(1);
    expect(firedAt(r), `${template} shot something other than the enemy`).toBe(true);
    // its road is the road of the same drive with nothing to shoot, tick for tick: position and hull yaw
    expect(r.track).toEqual(quiet.track);
    expect(Math.abs(r.end.x - (100 + length)), `${template} ended ${r.end.x}`).toBeLessThan(10);
  }, 120_000);
});

describe('rule F on the committed rules: the Pyre has no turret, so a move order is a move order', () => {
  it('a Pyre driven past an enemy inside its cannon\'s reach (Retaliation on) fires nothing while it is on the move, and the road is the road of the same drive with Retaliation off', () => {
    const length = 600;
    const ticks = Math.ceil((length / 48) * 30) + 120;
    const r = drive({ template: 'u2050.Pyre', foe: ['u2050.Hauler', 150], length, ticks });
    expect(onMove(r)).toHaveLength(0);
    const quiet = drive({ template: 'u2050.Pyre', foe: ['u2050.Hauler', 150], retaliation: false, length, ticks });
    expect(r.track).toEqual(quiet.track);
    expect(Math.abs(r.end.x - (100 + length))).toBeLessThan(10);
  }, 120_000);
});
