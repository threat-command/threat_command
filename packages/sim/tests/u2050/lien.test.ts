// Null Directive generals, slice N7 (docs/plans/2050-generals-null-build.md): the Lien, Grid's rank 2 card unit, on the committed 2050 rules. A walker whose arm does no damage: each shot at an enemy
// structure from range 250 takes 3 power from its owner's grid for 2 seconds and feeds it to the Lien's owner (`lienDrain`, N2). Only the Grid general builds it (wired after N7).
// Every expected number is written out here: a Reactor makes 6, the drain takes 3, range 250, +30 percent range is 325.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const VICTIM = 1;
const ME = 2;
const WEAPON = 'u2050.Weapon_LienDrain';
const setups = (assistRange?: number): PlayerSetup[] => [
  { index: VICTIM, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: ME, relation: 'enemies' }] },
  { index: ME, faction: 'u2050.FactionNullDirective', color: 2, money: 100000, ...(assistRange === undefined ? {} : { assist: { range: assistRange } as never }) },
];

type Obj = { id: string; buildable?: string; kinds: string[]; cost: { money: number }; components: { type: string; config: Record<string, unknown> }[] };
type Wpn = { id: string; range: number; damage: { type: string; primary: number }; targets?: string[] };
const files: RulesFiles = loadU2050Files();
const obj = (id: string): Obj => (files['objects']!.entries as Obj[]).find((o) => o.id === id)!;
const gun = (): Wpn => (files['weapons']!.entries as Wpn[]).find((w) => w.id === WEAPON)!;
const gridOf = (w: U2050World, p: number) => w.world.players[p]!;
/** The gap the weapon range is measured across: centre distance less the Reactor's corner reach (box 22 by 22: 31.1) and the Lien's major radius (20). */
const gap = (a: SimObject, b: SimObject): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) - Math.hypot(22, 22) - 20;

describe('the Lien in the rules', () => {
  it('is a Null machine vehicle (not infantry, not a large frame) that costs 900 with a zero-damage drain gun of range 250 and the lienDrain component', () => {
    const l = obj('u2050.Lien');
    expect(l.kinds).toContain('machine');
    expect(l.kinds).toContain('vehicle');
    expect(l.kinds).not.toContain('infantry');
    expect(l.kinds).not.toContain('largeFrame');
    expect(l.cost.money).toBe(900);
    expect(l.components.find((c) => c.type === 'lienDrain')?.config).toEqual({ drain: 3, seconds: 2 });
    expect(l.components.find((c) => c.type === 'powerUpkeep')?.config).toMatchObject({ draw: 2 });
    const g = gun();
    expect([g.range, g.damage.primary, g.damage.type]).toEqual([250, 0, 'deploy']);
    expect(g.targets).toEqual(['structure']);
  });

  it('is Grid\'s (buildable yes, its button on the Grid Fabricator bar only) and the Decree and Batch are untouched', () => {
    expect(obj('u2050.Lien').buildable).toBe('yes');
    const sets = loadU2050Files()['commandSets']!.entries as { id: string; slots: { command: string }[] }[];
    expect(sets.filter((x) => x.slots.some((sl) => sl.command === 'u2050.Cmd_TrainLien')).map((x) => x.id)).toEqual(['u2050.Set_Fabricator_Grid']);
    expect(obj('u2050.Decree').cost.money).toBe(3200);
    expect(obj('u2050.Batch').cost.money).toBe(1400);
  });
});

describe('the Lien in play', () => {
  /** A Lien of ME at (100,300) and an enemy Reactor 700 away, the Lien not yet ordered. */
  function scene(assistRange?: number) {
    const w = u2050World(5, undefined, 300, undefined, setups(assistRange));
    w.make('u2050.Core', VICTIM, 100, 100);
    w.make('u2050.Core', ME, 100, 700);
    const reactor = w.make('u2050.Reactor', VICTIM, 800, 300);
    const lien = w.make('u2050.Lien', ME, 100, 300);
    w.run(2);
    const base = { demand: gridOf(w, VICTIM).energyConsumption, supply: gridOf(w, ME).energyProduction, health: reactor.slots.body!.health };
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [lien.id], target: reactor.id } as never);
    /** Runs to the first shot; the distance between the two at that tick. */
    const toFirstShot = (): number => {
      for (let i = 0; i < 1800; i++) for (const e of w.run(1)) if (e.type === 'weaponFired' && e.source === lien.id && e.weapon === WEAPON) return gap(lien, reactor);
      throw new Error('the Lien never fired');
    };
    return { w, lien, reactor, base, toFirstShot };
  }

  it('ordered at an enemy Reactor it stops at 250, drains 3 (the victim\'s demand and its own supply rise) and never damages it', () => {
    const { w, reactor, base, toFirstShot } = scene();
    const d = toFirstShot();
    expect(d).toBeLessThanOrEqual(251); // 250 and the step it takes before it stops
    expect(d).toBeGreaterThan(225);
    w.run(600);
    expect(gridOf(w, VICTIM).energyConsumption - base.demand).toBe(3);
    expect(gridOf(w, ME).energyProduction - base.supply).toBe(3);
    expect(reactor.slots.body!.health).toBe(base.health);
  });

  it('with +30 percent range it starts from 325 and still drains 3', () => {
    const { w, base, toFirstShot } = scene(1.3);
    const d = toFirstShot();
    expect(d).toBeLessThanOrEqual(326); // 325 and the same step
    expect(d).toBeGreaterThan(300);
    w.run(120);
    expect(gridOf(w, VICTIM).energyConsumption - base.demand).toBe(3);
    expect(gridOf(w, ME).energyProduction - base.supply).toBe(3);
  });

  it('gives everything back 2 seconds after the last shot, with the Reactor unharmed', () => {
    const { w, lien, reactor, base, toFirstShot } = scene();
    toFirstShot();
    w.run(120);
    w.world.destroy(lien.id);
    w.run(70);
    expect(gridOf(w, VICTIM).energyConsumption).toBe(base.demand);
    expect(gridOf(w, ME).energyProduction).toBe(base.supply);
    expect(reactor.slots.body!.health).toBe(base.health);
  });
});
