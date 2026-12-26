// O5c of the 2050 objectives build (docs/plans/2050-objectives-build.md section 3): a 2050 town building (a `u2050.garrison.*` variant, kind `immuneToCapture`) is taken only by entering it. Neither
// capture path takes it: the Warden's capture order and the Levy's hold-to-claim are both refused, so a garrison's remembered owner is never a player's by a claim. And a defeat leaves the building
// standing, empty and neutral whatever owner the garrison remembered, so another player can garrison it again.
import { describe, expect, it } from 'vitest';
import type { CommandDef, SimObject } from '../../src';
import { claimsOf } from '../../src/combat/claims';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { garrisonOf } from '../../src/contain/garrison';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const STATION = 'u2050.garrison.PoliceStation';
const CLAIM = 'u2050.Ability_LevyCapture';
const CAPTURE = 'u2050.Ability_WardenCapture';
const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as never;

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');
const button = (w: U2050World, o: SimObject, power: string): CommandDef => powerButton(w.world, o, power) as CommandDef;
const verdict = (w: U2050World, o: SimObject, power: string, target: SimObject): string | null => powerTargetVerdict(w.world, o.owner, button(w, o, power), { obj: target.id }, o);
const rejects = (w: U2050World): number => w.events.filter((e) => e.type === 'commandRejected').length;

/** Sends `unit` into `building` and runs until it is the building's owner. */
function enter(w: U2050World, unit: SimObject, building: SimObject): void {
  w.world.enqueue({ type: 'enter', player: unit.owner, objects: [unit.id], target: building.id } as never);
  expect(w.until(() => building.owner === unit.owner, 600), `player ${unit.owner}'s rider gets in and the building turns theirs`).toBe(true);
}

/** Both Depots stand so that nobody is defeated until a test kills one. */
function twoPlayers(seed: number): { w: U2050World; argentDepot: SimObject; kilnDepot: SimObject; station: SimObject } {
  const w = u2050World(seed);
  const argentDepot = w.make('u2050.Depot', ARGENT, 300, 300);
  const kilnDepot = w.make('u2050.Depot', KILN, 2400, 2400);
  const station = w.make(STATION, 0, 800, 800);
  return { w, argentDepot, kilnDepot, station };
}

describe('a town building is not taken by a capture order or a claim', () => {
  it('the Levy\'s claim on a neutral garrison variant is refused, and no claim opens or finishes', () => {
    const { w, station } = twoPlayers(5);
    const levy = w.make('u2050.Levy', KILN, 736, 800);
    w.run(195);
    expect(verdict(w, levy, CLAIM, station)).toBe('invalidTarget');
    const before = rejects(w);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [levy.id], power: CLAIM, target: station.id } as never);
    w.run(1);
    expect(rejects(w)).toBe(before + 1);
    expect(claimsOf(w.world)?.size).toBe(0);
    w.run(1200); // longer than the 30 s claim
    expect(station.owner).toBe(0);
    expect(garrisonOf(station)?.count()).toBe(0);
    expect(claimsOf(w.world)?.of(station.id)).toBeUndefined();
  });

  it('the Warden\'s capture order on a neutral garrison variant is refused', () => {
    const { w, station } = twoPlayers(5);
    const warden = w.make('u2050.Warden', ARGENT, 740, 800);
    expect(verdict(w, warden, CAPTURE, station)).toBe('invalidTarget');
    // a neutral Depot beside it is still a target: the refusal is the garrison's, not the unit's
    expect(verdict(w, warden, CAPTURE, w.make('u2050.Depot', 0, 900, 900))).toBeNull();
  });

  it('the claim still takes the neutral buildings that are not town buildings', () => {
    const { w } = twoPlayers(5);
    const levy = w.make('u2050.Levy', KILN, 736, 1200);
    expect(verdict(w, levy, CLAIM, w.make('u2050.Depot', 0, 800, 1200))).toBeNull();
  });
});

describe('a defeat leaves the town building standing, empty and neutral', () => {
  it('a building that Argent\'s riders entered and left, and Kiln\'s riders then occupy, is neutral, empty and enterable after Kiln is defeated', () => {
    const { w, kilnDepot, station } = twoPlayers(5);
    const warden = w.make('u2050.Warden', ARGENT, 740, 800);
    enter(w, warden, station);
    w.world.enqueue({ type: 'evacuate', player: ARGENT, objects: [station.id] } as never);
    expect(w.until(() => station.owner === 0 && garrisonOf(station)?.count() === 0, 300), 'Argent leaves and the building is neutral').toBe(true);
    const kilnLevy = w.make('u2050.Levy', KILN, 1100, 800);
    enter(w, kilnLevy, station);
    w.world.kill(kilnDepot.id, KILL);
    w.run(5);
    expect(w.world.victory.isDefeated(KILN)).toBe(true);
    w.run(60);
    expect(dead(kilnLevy)).toBe(true);
    expect(dead(station)).toBe(false);
    expect(station.owner).toBe(0);
    expect(garrisonOf(station)?.count()).toBe(0);
    const second = w.make('u2050.Warden', ARGENT, 740, 800);
    enter(w, second, station);
    expect(garrisonOf(station)?.count()).toBe(1);
  });

  it('a garrison that remembers a player as its owner is still neutral and empty after that player is defeated', () => {
    const { w, kilnDepot, station } = twoPlayers(5);
    const levy = w.make('u2050.Levy', KILN, 1100, 800);
    enter(w, levy, station);
    garrisonOf(station)?.settleOwner(KILN); // what a finished claim used to leave behind
    w.world.kill(kilnDepot.id, KILL);
    w.run(65);
    expect(w.world.victory.isDefeated(KILN)).toBe(true);
    expect(dead(levy)).toBe(true);
    expect(dead(station)).toBe(false);
    expect(station.owner).toBe(0);
    expect(garrisonOf(station)?.count()).toBe(0);
    const warden = w.make('u2050.Warden', ARGENT, 740, 800);
    enter(w, warden, station);
    expect(garrisonOf(station)?.count()).toBe(1);
  });

  it('with two of the defeated player\'s riders inside, the building still ends neutral and empty (the riders die one at a time)', () => {
    const { w, kilnDepot, station } = twoPlayers(5);
    const first = w.make('u2050.Levy', KILN, 1100, 800);
    const second = w.make('u2050.Levy', KILN, 1100, 860);
    enter(w, first, station);
    w.world.enqueue({ type: 'enter', player: KILN, objects: [second.id], target: station.id } as never);
    expect(w.until(() => garrisonOf(station)?.count() === 2, 600)).toBe(true);
    garrisonOf(station)?.settleOwner(KILN);
    w.world.kill(kilnDepot.id, KILL);
    w.run(65);
    expect(w.world.victory.isDefeated(KILN)).toBe(true);
    expect(dead(first) && dead(second)).toBe(true);
    expect(dead(station)).toBe(false);
    expect(station.owner).toBe(0);
    expect(garrisonOf(station)?.count()).toBe(0);
    const warden = w.make('u2050.Warden', FRAY, 740, 800);
    enter(w, warden, station);
    expect(garrisonOf(station)?.count()).toBe(1);
  });

  it('the same with two riders and the garrison remembering no one (the ordinary case)', () => {
    const { w, kilnDepot, station } = twoPlayers(5);
    const first = w.make('u2050.Levy', KILN, 1100, 800);
    const second = w.make('u2050.Levy', KILN, 1100, 860);
    enter(w, first, station);
    w.world.enqueue({ type: 'enter', player: KILN, objects: [second.id], target: station.id } as never);
    expect(w.until(() => garrisonOf(station)?.count() === 2, 600)).toBe(true);
    w.world.kill(kilnDepot.id, KILL);
    w.run(65);
    expect(dead(first) && dead(second)).toBe(true);
    expect(station.owner).toBe(0);
    expect(garrisonOf(station)?.count()).toBe(0);
  });
});
