// `grantStealth` (EA GrantStealthBehavior.cpp:130-205), the GPS Scrambler's marker. Literal vectors: the stock marker (StartRadius 20, FinalRadius 100, RadiusGrowRate 10, KindOf VEHICLE INFANTRY)
// in fixture:glaA. The radius grows 10 per UPDATE (a plain Real in the INI, not per second): 30, 40 ... 100 on eight consecutive ticks, the last of which scans once more and destroys the marker.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimEvent, SimObject } from '../../src';
import { grantStealthOf } from '../../src/stealth/grant';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const stealthed = (o: SimObject): boolean => o.status[0]! >>> 18 & 1 ? true : false; // STATUS_NAMES index 18
const canStealth = (o: SimObject): boolean => (o.status[0]! >>> 20 & 1) === 1;

function world(players?: readonly PlayerSetup[]) {
  const g = glaAWorld(players === undefined ? {} : { players });
  const cc = g.spawn('fxg.GpsCC', 1, 100, 100);
  g.step(95); // a new power module recharges first: PowerGpsA's reload is 3000 ms = 90 ticks
  return { g, cc };
}
function fire(g: GlaAWorld, cc: SimObject, x: number, y: number): SimObject {
  g.world.enqueue({ type: 'specialPower', player: 1, objects: [cc.id], power: 'fxg.PowerGpsA', pos: { x, y } });
  g.step(1);
  return g.world.objects().find((o) => o.template.id === 'fxg.GpsMarkerA')!;
}

describe('grantStealth: the growing radius', () => {
  it('starts at StartRadius 20 and grows by RadiusGrowRate 10 on every update: 30, 40 ... 100 on eight consecutive ticks', () => {
    const { g, cc } = world();
    const fresh = g.world.create('fxg.GpsMarkerA', 1, { x: 500, y: 500, z: 0 }, 0);
    expect(grantStealthOf(fresh)!.scanRadius).toBe(20);
    g.world.destroy(fresh.id);
    g.step(1);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [cc.id], power: 'fxg.PowerGpsA', pos: { x: 500, y: 500 } });
    const radii: number[] = [];
    let marker: SimObject | undefined;
    for (let i = 0; i < 10; i++) {
      g.step(1);
      marker ??= g.world.objects().find((o) => o.template.id === 'fxg.GpsMarkerA' && ((o.status[0] ?? 0) & 1) === 0);
      if (marker !== undefined && ((marker.status[0] ?? 0) & 1) === 0) radii.push(grantStealthOf(marker)!.scanRadius);
    }
    expect(radii).toEqual([30, 40, 50, 60, 70, 80, 90]); // the 8th (radius 100) scans and destroys the marker in the same update
  });

  it('the final update scans at FinalRadius 100 once and destroys the marker; it is gone the tick after', () => {
    const { g, cc } = world();
    const marker = fire(g, cc, 500, 500);
    const made = g.world.tick;
    g.step(8);
    expect(((marker.status[0] ?? 0) & 1) === 1).toBe(true);
    expect(of(g.log, 'objectDestroyed').filter((e) => e.id === marker.id)).toHaveLength(1);
    g.step(5);
    expect(g.world.get(marker.id)).toBeUndefined();
    expect(g.world.tick - made).toBeGreaterThanOrEqual(8);
  });

  it('a unit is granted on the tick the radius first covers it: 55 away on the 4th update (radius 60, not 50)', () => {
    const { g, cc } = world();
    const ghost = g.spawn('fxg.Ghost', 1, 555, 500);
    g.step(1);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [cc.id], power: 'fxg.PowerGpsA', pos: { x: 500, y: 500 } });
    const seen: boolean[] = [];
    for (let i = 0; i < 8; i++) {
      g.step(1);
      seen.push(stealthed(ghost));
    }
    expect(seen).toEqual([false, false, false, true, true, true, true, true]);
  });

  it('a unit beyond FinalRadius is never granted (105 away)', () => {
    const { g, cc } = world();
    const ghost = g.spawn('fxg.Ghost', 1, 605, 500);
    fire(g, cc, 500, 500);
    g.step(30);
    expect(stealthed(ghost)).toBe(false);
    expect(canStealth(ghost)).toBe(false);
  });

  it('a unit exactly at the radius is outside (the range test is strict): 100 away is not granted by the final scan', () => {
    const { g, cc } = world();
    const ghost = g.spawn('fxg.Ghost', 1, 600, 500);
    fire(g, cc, 500, 500);
    g.step(30);
    expect(stealthed(ghost)).toBe(false);
  });
});

describe('grantStealth: who is granted', () => {
  it('the owner\'s infantry gets stealth: `canStealth` and `stealthed` are on (receiveGrant), and stay on - no time limit', () => {
    const { g, cc } = world();
    const ghost = g.spawn('fxg.Ghost', 1, 520, 500);
    fire(g, cc, 500, 500);
    g.step(10);
    expect(canStealth(ghost)).toBe(true);
    expect(stealthed(ghost)).toBe(true);
    g.step(600);
    expect(stealthed(ghost)).toBe(true);
  });

  it('an enemy in the radius is not granted (ALLOW_ALLIES only)', () => {
    const { g, cc } = world();
    const foe = g.spawn('fxg.Ghost', 2, 520, 500);
    fire(g, cc, 500, 500);
    g.step(10);
    expect(stealthed(foe)).toBe(false);
  });

  it('an ally of another player is granted, a neutral player\'s unit is not', () => {
    const { g, cc } = world([
      { index: 1, faction: 'fxg.FactionGla', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
      { index: 2, faction: 'fx.FactionUsa', color: 2, money: 5000 },
      { index: 3, faction: 'fx.FactionChina', color: 3, money: 0 },
      { index: 4, faction: 'fx.FactionChina', color: 4, money: 0 },
    ]);
    const ally = g.spawn('fxg.Ghost', 3, 520, 500);
    const stranger = g.spawn('fxg.Ghost', 4, 520, 510);
    fire(g, cc, 500, 500);
    g.step(10);
    expect(stealthed(ally)).toBe(true);
    expect(stealthed(stranger)).toBe(false);
  });

  it('only KindOf VEHICLE INFANTRY: a structure with a stealth module is left alone; a vehicle with no stealth module is untouched and nothing throws', () => {
    const { g, cc } = world();
    const building = g.spawn('fxg.GhostBuilding', 1, 520, 500);
    const brick = g.spawn('fxg.Brick', 1, 480, 500);
    fire(g, cc, 500, 500);
    expect(() => g.step(10)).not.toThrow();
    expect(stealthed(building)).toBe(false);
    expect(stealthed(brick)).toBe(false);
    expect(canStealth(brick)).toBe(false);
  });

  it('a dying unit is skipped', () => {
    const { g, cc } = world();
    const ghost = g.spawn('fxg.Ghost', 1, 520, 500);
    ghost.status[0] = (ghost.status[0] ?? 0) | (1 << 1); // dying
    fire(g, cc, 500, 500);
    g.step(10);
    expect(stealthed(ghost)).toBe(false);
  });

  it('a unit that walks into the circle later is not granted: the scan is a pulse, over in eight ticks', () => {
    const { g, cc } = world();
    fire(g, cc, 500, 500);
    g.step(12);
    const late = g.spawn('fxg.Ghost', 1, 520, 500);
    g.step(30);
    expect(stealthed(late)).toBe(false);
  });

  it('many units at once are all granted in the one pass', () => {
    const { g, cc } = world();
    const crowd: SimObject[] = [];
    for (let i = 0; i < 6; i++) crowd.push(g.spawn('fxg.Ghost', 1, 480 + i * 8, 500 + (i % 2) * 8));
    fire(g, cc, 500, 500);
    g.step(10);
    expect(crowd.every(stealthed)).toBe(true);
  });
});

describe('the GPS Scrambler power', () => {
  it('is a normal special power: the marker appears at the target, the power then waits its reload (3000 ms = 90 ticks)', () => {
    const { g, cc } = world();
    fire(g, cc, 500, 500);
    expect(of(g.log, 'specialPowerFired').map((e) => e.power)).toEqual(['fxg.PowerGpsA']);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [cc.id], power: 'fxg.PowerGpsA', pos: { x: 600, y: 600 } });
    g.step(5);
    expect(of(g.log, 'commandRejected').some((e) => e.reason === 'notReady')).toBe(true);
    g.step(90);
    g.world.enqueue({ type: 'specialPower', player: 1, objects: [cc.id], power: 'fxg.PowerGpsA', pos: { x: 600, y: 600 } });
    g.step(2);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(2);
  });

  it('is the owner\'s: the marker belongs to the player who fired it', () => {
    const { g, cc } = world();
    const marker = fire(g, cc, 500, 500);
    expect(marker.owner).toBe(1);
    expect([marker.pos.x, marker.pos.y]).toEqual([500, 500]);
  });
});
