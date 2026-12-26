// O5b of the 2050 objectives build (docs/plans/2050-objectives-build.md section 3, and the designer's ruling of 2026-12-12): when a player is defeated, a 2050 neutral town building that its
// infantry are sitting in is not killed with them. The riders die, the building stands, empties and returns to player 0, and another player can garrison it again.
// A garrison that is not a 2050 town building (riders of kind `infantry`, as every Zero Hour garrison and Kiln's Blockhouse) is killed with its owner's other objects, exactly as before.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { garrisonOf } from '../../src/contain/garrison';
import { hasStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const STATION = 'u2050.garrison.PoliceStation';
const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as never;

interface Row { id: string; components: { type: string; config: { allowInsideKindOf?: string[] } }[] }

/** The Zero Hour shape of a neutral garrison building: the same Police Station, but its riders are any `infantry` (as the civilian buildings of the stock maps) and not the 2050 `garrisoner`. */
function zeroHourShaped(files: RulesFiles): void {
  const row = (files['objects']?.entries as Row[]).find((r) => r.id === STATION) as Row;
  const c = row.components.find((x) => x.type === 'container.garrison');
  if (c === undefined) throw new Error('the station has no garrison');
  c.config.allowInsideKindOf = ['infantry'];
}

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** Argent's Warden is inside a neutral station; Argent's only Depot is then killed and Argent is defeated. */
function defeatWithRiders(edit?: (f: RulesFiles) => void): { w: U2050World; station: SimObject; warden: SimObject; kilnLevy: SimObject } {
  const w = u2050World(5, edit);
  const depot = w.make('u2050.Depot', ARGENT, 300, 300);
  w.make('u2050.Depot', KILN, 2400, 2400);
  const station = w.make(STATION, 0, 800, 800);
  const warden = w.make('u2050.Warden', ARGENT, 740, 800);
  const kilnLevy = w.make('u2050.Levy', KILN, 1500, 800);
  w.world.enqueue({ type: 'enter', player: ARGENT, objects: [warden.id], target: station.id } as never);
  expect(w.until(() => station.owner === ARGENT, 300), "the Warden gets in and the station turns Argent's").toBe(true);
  expect(garrisonOf(station)?.count()).toBe(1);
  w.world.kill(depot.id, KILL);
  w.run(5);
  expect(w.world.victory.isDefeated(ARGENT)).toBe(true);
  return { w, station, warden, kilnLevy };
}

describe('a defeated player and the town building its infantry sit in', () => {
  it('the riders die, the building stands, empty and neutral, and another player can garrison it again', () => {
    const { w, station, warden, kilnLevy } = defeatWithRiders();
    w.run(60);
    expect(dead(warden)).toBe(true);
    expect(dead(station)).toBe(false);
    expect(w.world.get(station.id)).toBe(station);
    expect(station.owner).toBe(0);
    expect(garrisonOf(station)?.count()).toBe(0);
    w.world.enqueue({ type: 'enter', player: KILN, objects: [kilnLevy.id], target: station.id } as never);
    expect(w.until(() => station.owner === KILN, 600), "Kiln's Levy garrisons the freed station").toBe(true);
    expect(garrisonOf(station)?.count()).toBe(1);
  });

  it('a garrison that is not a 2050 town building (Zero Hour riders) is killed with the rest, as before', () => {
    const { w, station, warden } = defeatWithRiders(zeroHourShaped);
    w.run(60);
    expect(dead(warden)).toBe(true);
    expect(dead(station)).toBe(true);
  });
});
