// The Nomad's jet pack (docs/plans/NOMAD_JETPACK_2026-11-08.md, docs/components/jet-pack.md) on the real 2050 rules, flat map. Every number is added up by hand beside it.
// A 1,200 unit jump: lift 30 ticks (1 s), cruise (1200 - 120) / 8 = 135 ticks (240 units a second), descent 30 ticks (1 s) = 195 ticks.
import { describe, expect, it } from 'vitest';
import { compileContent, hasStatus, rulesetFromFiles } from '../../src';
import type { SimObject } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { jetPackOf } from '../../src/jetPack';
import { glaRuleset } from '../fixtures/glaEngine';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const FRAY = 3;
const POWER = 'u2050.Ability_NomadJetPack';

const slotOf = (g: U2050World, nomad: SimObject) => g.world.powers.slotsOf(nomad).find((s) => s.def.id === POWER)!;
const jet = (g: U2050World, nomad: SimObject): void => {
  g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [nomad.id], power: POWER, pos: { x: 1700, y: 1000 } });
};
const rejections = (g: U2050World) => g.events.filter((e) => e.type === 'commandRejected');

/** A ready Nomad at (500, 1000), alone but for its enemies' reactors out of the way. */
function ready(g: U2050World): SimObject {
  const nomad = g.make('u2050.Nomad', FRAY, 500, 1000);
  slotOf(g, nomad).setReadyTick(g.world.tick);
  return nomad;
}

describe('the gate: the factory exists only for content that configures it', () => {
  it('the 2050 content registers jetPack; a Zero Hour-shaped ruleset does not', () => {
    expect(partsU2050(compileContent(rulesetFromFiles(loadU2050Files()))).factories.map((f) => f.type)).toContain('jetPack');
    expect(partsU2050(compileContent(glaRuleset())).factories.map((f) => f.type)).not.toContain('jetPack');
  });
});

describe('a jump of 1,200 units', () => {
  it('lifts for 30 ticks, cruises 80 up at 8 units a tick, descends for 30 ticks and stands idle at the spot 195 ticks after the order', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    const start = g.world.tick;
    jet(g, nomad);
    g.run(1);
    expect(rejections(g)).toEqual([]);
    expect(nomad.layer).toBe('air');
    // in the air: shootable by anti-air, no orders, no collisions, no weapons, not stealthed
    expect(hasStatus(nomad.status, 'airborneTarget') && hasStatus(nomad.status, 'noCollisions') && hasStatus(nomad.status, 'noAttack') && hasStatus(nomad.status, 'inFlight')).toBe(true);
    expect(hasStatus(nomad.status, 'stealthed')).toBe(false);
    g.run(29); // 30 ticks into the lift: 80 up, still over the launch point
    expect([nomad.pos.x, nomad.pos.y, nomad.pos.z]).toEqual([500, 1000, 80]);
    g.run(10); // 10 ticks of cruise: 80 units on
    expect([Math.round(nomad.pos.x), nomad.pos.z]).toEqual([580, 80]);
    let landed = 0;
    while (nomad.layer === 'air' && landed < 400) {
      g.run(1);
      landed++;
    }
    const ticks = g.world.tick - start;
    expect(ticks).toBeGreaterThanOrEqual(195); // 195 plus the tick the order waits for its handler
    expect(ticks).toBeLessThanOrEqual(197);
    expect([Math.round(nomad.pos.x), Math.round(nomad.pos.y), nomad.pos.z, nomad.layer]).toEqual([1700, 1000, 0, 'ground']);
    expect(hasStatus(nomad.status, 'airborneTarget') || hasStatus(nomad.status, 'noCollisions') || hasStatus(nomad.status, 'noAttack') || hasStatus(nomad.status, 'inFlight')).toBe(false);
    expect(jetPackOf(nomad)?.flying()).toBe(false);
  });

  it('is stealthed again after standing still, and takes orders again', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    jet(g, nomad);
    g.until(() => g.world.tick > 10 && nomad.layer === 'ground', 400);
    g.run(60);
    expect(hasStatus(nomad.status, 'stealthed')).toBe(true);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [nomad.id], to: { x: 1700, y: 1200 } });
    g.run(60);
    expect(nomad.pos.y).toBeGreaterThan(1010);
  });

  it('recharges for 90 seconds (2,700 ticks) from the launch: not ready at 2,690, ready at 2,720; the next order is refused while it recharges', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    const slot = slotOf(g, nomad);
    expect(slot.isReady()).toBe(true);
    jet(g, nomad);
    g.run(1);
    const launch = g.world.tick;
    expect(slot.isReady()).toBe(false);
    g.until(() => nomad.layer === 'ground' && g.world.tick > launch + 5, 400);
    jet(g, nomad);
    g.run(2);
    expect(rejections(g).map((e) => (e as { reason: string }).reason)).toEqual(['notReady']);
    g.run(launch + 2690 - g.world.tick);
    expect(slot.isReady()).toBe(false);
    g.run(30);
    expect(slot.isReady()).toBe(true);
  });
});

describe('in the air', () => {
  it('refuses a move order and a stop order, and the flight goes on', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    jet(g, nomad);
    g.run(40);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [nomad.id], to: { x: 200, y: 200 } });
    g.world.enqueue({ type: 'stop', player: FRAY, objects: [nomad.id] });
    g.run(2);
    expect(rejections(g).map((e) => (e as { reason: string }).reason)).toEqual(['busy', 'busy']);
    g.run(10);
    expect(nomad.pos.x).toBeGreaterThan(600);
    expect(nomad.layer).toBe('air');
  });

  it('anti-air shoots him down; his body comes down where he was, on the ground', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    for (let i = 0; i < 30; i++) g.make('u2050.Hail', ARGENT, 900 + 100 * (i % 3), 1020 + 12 * Math.floor(i / 3));
    jet(g, nomad);
    g.run(120);
    expect(nomad.slots.body?.health ?? 0).toBeLessThanOrEqual(0);
    expect(nomad.pos.z).toBe(0);
    expect(nomad.layer).toBe('ground');
    expect(nomad.pos.x).toBeGreaterThan(500);
    expect(nomad.pos.x).toBeLessThan(1700);
  });

  it('a ground-only rifle beside the path never fires at him', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    const ram = g.make('u2050.Ram', ARGENT, 1000, 1040); // a tank: its gun hits ground only
    g.make('u2050.Partisan', FRAY, 1000, 1100); // control: the same tank does fire at a man on the ground
    jet(g, nomad);
    const shots = g.run(170).filter((e) => e.type === 'weaponFired' && e.source === ram.id);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.filter((e) => e.type === 'weaponFired' && e.target.kind === 'object' && e.target.id === nomad.id)).toEqual([]);
    expect(nomad.slots.body?.health).toBe(nomad.slots.body?.maxHealth);
  });
});

describe('the landing search', () => {
  it('refuses a target off the map and does not spend the power', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [nomad.id], power: POWER, pos: { x: -400, y: -400 } });
    g.run(2);
    expect(rejections(g).map((e) => (e as { reason: string }).reason)).toEqual(['invalidTarget']);
    expect(nomad.layer).toBe('ground');
    expect(slotOf(g, nomad).isReady()).toBe(true);
  });

  it('lands beside a unit that stands on the target spot', () => {
    const g = u2050World(1);
    const nomad = ready(g);
    const blocker = g.make('u2050.Ram', ARGENT, 1700, 1000);
    jet(g, nomad);
    g.until(() => g.world.tick > 10 && nomad.layer === 'ground', 400);
    const d = Math.hypot(nomad.pos.x - blocker.pos.x, nomad.pos.y - blocker.pos.y);
    expect(d).toBeGreaterThan(5);
    expect(d).toBeLessThan(150);
  });
});

describe('his carbine hits air and ground', () => {
  it('fires at a helicopter hovering beside him', () => {
    const g = u2050World(1);
    const nomad = g.make('u2050.Nomad', FRAY, 500, 1000);
    g.make('u2050.Mantis', ARGENT, 560, 1000, 100);
    const shots = g.run(200).filter((e) => e.type === 'weaponFired' && e.source === nomad.id && e.weapon === 'u2050.Weapon_NomadCarbine');
    expect(shots.length).toBeGreaterThan(0);
  });
});
