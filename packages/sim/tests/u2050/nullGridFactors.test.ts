// Null Directive generals, slice N2 (docs/plans/2050-generals-null-build.md): the two player factors `tap.take` (the Mite's power Tap) and `blackout.duration` (the Blackout), and the Lien's drain
// (`lienDrain`, a hand-built test Lien: the Lien unit is slice N7). Every number is written out: a Reactor makes 6, the Mite takes 50 percent (3) and idles at 2; `tap.take` 1.5 takes 75 percent
// (floor 4.5 = 4), 2.0 all of it (6) and scales the idle draw to 3; the Blackout lasts 10 s = 300 ticks, 15 s = 450 under `blackout.duration` 1.5. The Lien drains 3 for 2 s = 60 ticks after a shot
// (4 under 1.5). Without a naming upgrade every number is as before (the first expectations of each block).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { tapOf } from '../../src/tap';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const VICTIM = 1;
const ME = 2;
const FRAY = 3;
const PLAYERS: PlayerSetup[] = [
  { index: VICTIM, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: ME, relation: 'enemies' }, { with: FRAY, relation: 'enemies' }] },
  { index: ME, faction: 'u2050.FactionNullDirective', color: 2, money: 100000, relations: [{ with: FRAY, relation: 'enemies' }] },
  { index: FRAY, faction: 'u2050.FactionFray', color: 3, money: 100000 },
];
const TAKE15 = 'test.Upgrade_Take15';
const TAKE20 = 'test.Upgrade_Take20';
const DUR15 = 'test.Upgrade_Dur15';
const UNUSED = 'test.Upgrade_Unused';
const LIEN = 'test.Lien';

type Entry = Record<string, unknown> & { id: string };
type Obj = Entry & { components: { key: string; type: string; config: Record<string, unknown> }[]; weaponSets: { weapons: { slot: string; ref: string }[] }[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

/** The upgrades that name the factors, and a Lien: the Auger with a zero-damage drain gun of range 200 and `lienDrain` {3, 2 s} in place of its feed. */
function edit(files: RulesFiles): void {
  const up = (id: string, factors?: Record<string, number>): void => {
    entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(factors !== undefined ? { playerEffects: { factors } } : {}), unmapped: [] });
  };
  up(TAKE15, { 'tap.take': 1.5 });
  up(TAKE20, { 'tap.take': 2 });
  up(DUR15, { 'blackout.duration': 1.5 });
  up(UNUSED);
  const weapons = entries(files, 'weapons') as unknown as { id: string; damage: { primary: number }; range: number }[];
  const gun = JSON.parse(JSON.stringify(weapons.find((w) => w.id === 'u2050.Weapon_AugerDrill'))) as (typeof weapons)[number];
  gun.id = 'test.Weapon_Lien';
  gun.damage.primary = 0;
  (gun.damage as { type: string }).type = 'deploy'; // a gun that does no damage is a weapon to WeaponSet.chooseFor only as 'deploy' or 'unresistable'
  gun.range = 200;
  weapons.push(gun);
  const objects = entries(files, 'objects') as Obj[];
  const lien = JSON.parse(JSON.stringify(objects.find((o) => o.id === 'u2050.Auger'))) as Obj;
  lien.id = LIEN;
  lien.weaponSets[0]!.weapons[0]!.ref = 'test.Weapon_Lien';
  lien.components = lien.components.filter((c) => c.type !== 'drillFeed' && c.type !== 'frontShield' && c.type !== 'powerUpkeep');
  lien.components.push({ key: 'ab.Lien.0', type: 'lienDrain', config: { drain: 3, seconds: 2 } });
  objects.push(lien);
}

const world = (...owned: [number, string][]): U2050World => {
  const w = u2050World(5, edit, 300, undefined, PLAYERS);
  for (const [p, u] of owned) w.world.services.economy.addPlayerUpgrade(p, u);
  return w;
};
const place = (hacker: SimObject, target: SimObject): boolean => (hacker.slots.infiltrate as NonNullable<SimObject['slots']['infiltrate']>).execute('tap', target);
const gridOf = (w: U2050World, p: number) => w.world.players[p]!;

describe('tap.take', () => {
  /** A Mite of ME inside VICTIM's Reactor (output 6): what it holds after the Tap settles. */
  const held = (...owned: [number, string][]): number => {
    const w = world(...owned);
    w.make('u2050.Core', VICTIM, 100, 100);
    const reactor = w.make('u2050.Reactor', VICTIM, 200, 200);
    const mite = w.make('u2050.Mite', ME, 300, 100);
    w.run(2);
    expect(place(mite, reactor)).toBe(true);
    w.run(40);
    return tapOf(mite)!.held;
  };

  it('a Reactor of output 6 gives the Mite 3 today, 4 under tap.take 1.5 (75 percent of 6 is 4.5, floored) and 6 under 2.0', () => {
    expect(held()).toBe(3);
    expect(held([ME, UNUSED])).toBe(3);
    expect(held([ME, TAKE15])).toBe(4);
    expect(held([ME, TAKE20])).toBe(6);
  });

  it('it is the tapper\'s factor: the victim holding it changes nothing', () => {
    expect(held([VICTIM, TAKE15])).toBe(3);
  });

  it('the amounts reach both grids: the victim\'s demand and the tapper\'s supply move by 4', () => {
    const w = world([ME, TAKE15]);
    w.make('u2050.Core', VICTIM, 100, 100);
    const reactor = w.make('u2050.Reactor', VICTIM, 200, 200);
    const mite = w.make('u2050.Mite', ME, 300, 100);
    w.run(2);
    const demand = gridOf(w, VICTIM).energyConsumption;
    const supply = gridOf(w, ME).energyProduction;
    place(mite, reactor);
    w.run(40);
    expect(gridOf(w, VICTIM).energyConsumption - demand).toBe(4);
    expect(gridOf(w, ME).energyProduction - supply).toBe(4);
  });

  it('the idle draw in a building that makes no power is 2 today and 3 under tap.take 1.5', () => {
    const idle = (...owned: [number, string][]): number => {
      const w = world(...owned);
      const hub = w.make('u2050.CommandBunker', VICTIM, 200, 200);
      const mite = w.make('u2050.Mite', ME, 300, 100);
      w.run(2);
      expect(place(mite, hub)).toBe(true);
      w.run(40);
      return tapOf(mite)!.held;
    };
    expect(idle()).toBe(2);
    expect(idle([ME, TAKE15])).toBe(3);
  });

  it('a card bought mid-match applies within half a second', () => {
    const w = world();
    w.make('u2050.Core', VICTIM, 100, 100);
    const reactor = w.make('u2050.Reactor', VICTIM, 200, 200);
    const mite = w.make('u2050.Mite', ME, 300, 100);
    w.run(2);
    place(mite, reactor);
    w.run(40);
    expect(tapOf(mite)!.held).toBe(3);
    w.world.services.economy.addPlayerUpgrade(ME, TAKE15);
    w.run(15);
    expect(tapOf(mite)!.held).toBe(4);
  });
});

describe('blackout.duration', () => {
  /** ME's Blackout, charged, fired: the launch tick and the tick `blackoutEnded` is told for VICTIM. */
  const blackout = (...owned: [number, string][]): { start: number; end: number } => {
    const w = world(...owned);
    const bo = w.make('u2050.Blackout', ME, 280, 280);
    w.make('u2050.Core', VICTIM, 100, 100);
    w.run(4600);
    w.world.enqueue({ type: 'specialPower', player: ME, objects: [bo.id], power: 'u2050.Power_Blackout' } as never);
    const events = w.run(700);
    const started = events.find((e) => e.type === 'blackoutStarted');
    const ended = events.find((e) => e.type === 'blackoutEnded');
    expect(started).toMatchObject({ by: ME });
    expect(ended).toMatchObject({ target: VICTIM, by: ME });
    return { start: (started as { tick: number }).tick, end: (ended as { tick: number }).tick };
  };

  it('lasts 300 ticks as before, and 450 under blackout.duration 1.5: it ends on tick T+450', () => {
    const base = blackout();
    expect(base.end - base.start).toBe(300);
    const long = blackout([ME, DUR15]);
    expect(long.end - long.start).toBe(450);
  });
});

describe('the Lien drain', () => {
  /** A Lien of ME at (300,300) ordered at `target`; the victim's and ME's grids before the order. */
  function scene(victimOwner = VICTIM, ...owned: [number, string][]) {
    const w = world(...owned);
    w.make('u2050.Core', VICTIM, 100, 100);
    w.make('u2050.Core', ME, 100, 700);
    const target = victimOwner === FRAY ? w.make('u2050.FlakNest', FRAY, 450, 300) : w.make('u2050.Reactor', VICTIM, 450, 300);
    const lien = w.make(LIEN, ME, 300, 300);
    const hp = target.slots.body!;
    hp.maxHealth = 100000;
    hp.health = 100000;
    w.run(2);
    const base = { demand: gridOf(w, victimOwner).energyConsumption, supply: gridOf(w, ME).energyProduction, mine: gridOf(w, ME).energyConsumption };
    const fire = (): void => w.world.enqueue({ type: 'attackObject', player: ME, objects: [lien.id], target: target.id } as never);
    return { w, lien, target, base, fire };
  }

  it('shooting an enemy Reactor moves 3 power from its owner to the Lien\'s, without damaging it', () => {
    const { w, target, base, fire } = scene();
    fire();
    w.run(60);
    expect(gridOf(w, VICTIM).energyConsumption - base.demand).toBe(3);
    expect(gridOf(w, ME).energyProduction - base.supply).toBe(3);
    expect(target.slots.body!.health).toBe(100000);
  });

  it('under tap.take 1.5 it moves 4 (3 x 1.5, floored)', () => {
    const { w, base, fire } = scene(VICTIM, [ME, TAKE15]);
    fire();
    w.run(60);
    expect(gridOf(w, VICTIM).energyConsumption - base.demand).toBe(4);
    expect(gridOf(w, ME).energyProduction - base.supply).toBe(4);
  });

  it('it holds for as long as the Lien fires and gives everything back 2 s (60 ticks) after the last shot', () => {
    const { w, target, base, fire } = scene();
    fire();
    w.run(300);
    expect(gridOf(w, VICTIM).energyConsumption - base.demand).toBe(3); // still held after 10 s of firing
    w.world.destroy(target.id); // nothing left to shoot, and the Core is out of range: the last shot was a tick ago
    w.run(2);
    expect(gridOf(w, VICTIM).energyConsumption - base.demand).toBe(3); // the clock has not run out
    w.run(70);
    expect(gridOf(w, VICTIM).energyConsumption).toBe(base.demand);
    expect(gridOf(w, ME).energyProduction).toBe(base.supply);
    expect(target.slots.body!.health).toBe(100000);
  });

  it('the Lien\'s death gives it back at once', () => {
    const { w, lien, base, fire } = scene();
    fire();
    w.run(60);
    expect(gridOf(w, ME).energyProduction - base.supply).toBe(3);
    w.world.destroy(lien.id);
    w.run(1);
    expect(gridOf(w, VICTIM).energyConsumption).toBe(base.demand);
    expect(gridOf(w, ME).energyProduction).toBe(base.supply);
  });

  it('the Lien\'s capture gives it back at once, and the new owner is not fed', () => {
    const { w, lien, base, fire } = scene();
    fire();
    w.run(60);
    w.world.changeOwner(lien, FRAY, 'capture');
    w.run(1);
    expect(gridOf(w, VICTIM).energyConsumption).toBe(base.demand);
    expect(gridOf(w, ME).energyProduction).toBe(base.supply);
    expect(gridOf(w, FRAY).energyProduction).toBe(0);
  });

  it('against a Fray building (no grid) nothing is taken and nothing is fed', () => {
    const { w, target, base, fire } = scene(FRAY);
    fire();
    w.run(120);
    expect(target.slots.body!.health).toBe(100000);
    expect(gridOf(w, FRAY).energyConsumption).toBe(base.demand);
    expect(gridOf(w, ME).energyProduction).toBe(base.supply);
  });

  it('a save in the middle of a drain reloads to the same hash, which stays the same, and the give-back still happens', () => {
    const { w, target, base, fire } = scene();
    fire();
    w.run(60);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = world();
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    w.world.destroy(target.id);
    b.world.destroy(target.id);
    for (let i = 0; i < 100; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(gridOf(b, VICTIM).energyConsumption).toBe(base.demand);
    expect(gridOf(b, ME).energyProduction).toBe(base.supply);
  });
});
