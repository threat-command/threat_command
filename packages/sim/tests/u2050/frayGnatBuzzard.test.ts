// Fray slice F9 (docs/plans/2050-generals-fray-build.md 1.5 and 1.7): the Gnat, the Buzzard and Locust Run as committed content (content/packs/u2050-rules), on the real engine parts. Nothing is edited
// into the rules here: the Sky Rats general (F11) adds the Gnat from the start and the Buzzard by card, so the training test grants the general's upgrade. Expected numbers are written out.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { wreckOf } from '../../src/scrap';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const LAUNCH = 'u2050.Ability_BuzzardLaunch';
const LOCUST = 'u2050.Power_LocustRun';
const BOLT = 'u2050.Power_BoltOn';

const hp = (o: SimObject): number => (o.slots.body as NonNullable<SimObject['slots']['body']>).health;
const shots = (o: SimObject): number => weaponsOf(o)?.shotsFired ?? 0;
const of = (g: U2050World, template: string): SimObject[] => g.world.objects().filter((o) => o.template.id === template);
const held = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const rejected = (ev: readonly SimEvent[]): string[] => ev.filter((e) => e.type === 'commandRejected').map((e) => (e as unknown as { reason: string }).reason);

type Entry = Record<string, unknown> & { id: string };

describe('the committed data', () => {
  const rules = (id: string): Entry => (loadU2050Files()['objects']!.entries as Entry[]).find((o) => o.id === id)!;
  it('only the Sky Rats build them (the Buzzard also needs its card), and the Locust Gnat is a helper nobody builds', () => {
    expect(rules('u2050.Gnat')['prerequisites']).toEqual([{ upgrade: 'u2050.Upgrade_GeneralSkyRats' }]);
    expect(rules('u2050.Buzzard')['prerequisites']).toEqual([{ upgrade: 'u2050.Upgrade_GeneralSkyRats' }, { science: 'u2050.Science_Unit_Buzzard' }]);
    expect(rules('u2050.LocustGnat')['buildable']).toBe('no');
  });
  it('the Gnat gun has a clip of 0 (no ammo to run out of) and hits ground and air', () => {
    const w = (loadU2050Files()['weapons']!.entries as Entry[]).find((x) => x.id === 'u2050.Weapon_GnatGun')!;
    expect(w['clipSize']).toBe(0);
    expect(w['targets']).toEqual(['ground', 'airborneVehicle', 'airborneInfantry']);
  });
});

describe('Gnat', () => {
  it('leaves the Chop Shop and rises: built for 360 money (400 with Sky Rats\' aircraft tilt, -10%), it is airborne within five seconds', () => {
    const g = u2050World(1);
    g.world.players[FRAY]!.upgrades.add('u2050.Upgrade_GeneralSkyRats');
    const shop = g.make('u2050.ChopShop', FRAY, 400, 400);
    g.make('u2050.Workshop', FRAY, 200, 200);
    const player = g.world.players[FRAY]!;
    player.money = 1000;
    g.world.enqueue({ type: 'train', player: FRAY, objects: [shop.id], template: 'u2050.Gnat', count: 1 } as never);
    g.run(2);
    expect(player.money).toBe(640);
    expect(g.until(() => of(g, 'u2050.Gnat').length === 1, 900)).toBe(true);
    const gnat = of(g, 'u2050.Gnat')[0] as SimObject;
    expect(gnat.owner).toBe(FRAY);
    g.run(150);
    expect(gnat.pos.z).toBeGreaterThan(50);
    expect(hp(gnat)).toBe(110);
  });

  /** One Gnat and one unarmed target with 100000 health, so the 60 s count shots rather than a kill. */
  function sixtySeconds(target: string, x: number, y: number) {
    const g = u2050World(1);
    const gnat = g.make('u2050.Gnat', FRAY, 500, 500);
    const foe = g.make(target, KILN, x, y);
    foe.slots.body!.maxHealth = 100000;
    foe.slots.body!.health = 100000;
    g.run(30 * 60);
    return { gnat, foe };
  }

  it('a Fray player without the Sky Rats general cannot train one: nothing is taken', () => {
    const g = u2050World(1);
    const shop = g.make('u2050.ChopShop', FRAY, 400, 400);
    g.world.players[FRAY]!.money = 1000;
    g.world.enqueue({ type: 'train', player: FRAY, objects: [shop.id], template: 'u2050.Gnat', count: 1 } as never);
    g.run(2);
    expect(g.world.players[FRAY]!.money).toBe(1000);
  });

  it('shoots a ground vehicle and never flies off to rearm: 60 s of fire, still where it started', () => {
    const { gnat, foe } = sixtySeconds('u2050.Hauler', 580, 500);
    expect(hp(foe)).toBeLessThan(99900);
    expect(shots(gnat)).toBeGreaterThan(150); // a shot every 0.3 s for a minute, never empty
    expect(Math.hypot(gnat.pos.x - 500, gnat.pos.y - 500)).toBeLessThan(60);
    expect(hp(gnat)).toBe(110);
  });

  it('shoots a hovering aircraft too (a Kiln Ferry)', () => {
    const { gnat, foe } = sixtySeconds('u2050.Ferry', 560, 500);
    expect(hp(foe)).toBeLessThan(99900);
    expect(shots(gnat)).toBeGreaterThan(150);
    expect(Math.hypot(gnat.pos.x - 500, gnat.pos.y - 500)).toBeLessThan(100);
  });

  it('a wreck holds 0.125 of its 400 money cost: 50 scrap', () => {
    const g = u2050World(1);
    g.make('u2050.Gnat', FRAY, 500, 500).slots.body?.kill();
    g.run(30);
    const wrecks = of(g, 'u2050.Wreck');
    expect(wrecks).toHaveLength(1);
    expect(wreckOf(wrecks[0] as SimObject)!.scrap).toBe(50);
  });

  it('Bolt-on repairs a hovering Gnat: 50 of 110 health back to full in five seconds for 6 scrap', () => {
    const g = u2050World(5);
    const hideout = g.make('u2050.Hideout', FRAY, 300, 300);
    g.world.players[FRAY]!.sciences.add('u2050.Science_BoltOn');
    g.world.players[FRAY]!.scrap = 100;
    g.run(1800); // the power's reload runs from the day the Hideout stands
    const gnat = g.make('u2050.Gnat', FRAY, 500, 500);
    g.run(150);
    expect(gnat.pos.z).toBeGreaterThan(50);
    gnat.slots.body!.health = 50;
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [hideout.id], power: BOLT, pos: { x: 500, y: 500 } } as never);
    expect(rejected(g.run(2))).toEqual([]);
    g.run(200);
    expect(hp(gnat)).toBeCloseTo(110, 6);
    expect(g.world.players[FRAY]!.scrap).toBe(94);
  });
});

describe('Buzzard', () => {
  const ticksAboard = (g: U2050World, carrier: SimObject): number => (carrier.slots.contain?.passengers() ?? []).filter((id) => g.world.get(id)?.template.id === 'u2050.Tick').length;

  it('is built carrying three Ticks and is slow, unarmed and 800 money', () => {
    const g = u2050World(1);
    const buzz = g.make('u2050.Buzzard', FRAY, 500, 500);
    g.run(2);
    expect(ticksAboard(g, buzz)).toBe(3);
    expect(shots(buzz)).toBe(0);
    expect(buzz.template.weapons ?? []).toEqual([]);
    const loco = (loadU2050Files()['locomotors']!.entries as Entry[]).find((l) => l.id === 'u2050.Loco_HoverSlow')!;
    expect(loco['speed']).toBe(45);
  });

  it('throws three Ticks that each latch a tank, then restocks one at 20 s and is full again by 80 s', () => {
    const g = u2050World(1);
    const buzz = g.make('u2050.Buzzard', FRAY, 500, 500);
    const rams = [480, 540, 600].map((y) => g.make('u2050.Ram', KILN, 650, y));
    g.run(2);
    const first = g.world.tick;
    for (const r of rams) {
      g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [buzz.id], power: LAUNCH, pos: { x: r.pos.x, y: r.pos.y } } as never);
      expect(rejected(g.run(60))).toEqual([]);
    }
    g.run(120);
    expect(ticksAboard(g, buzz)).toBe(0);
    expect(rams.map(held)).toEqual([true, true, true]);
    expect(g.until(() => ticksAboard(g, buzz) === 1, 30 * 40)).toBe(true);
    // the wait starts when the count first drops below three (the first throw) and takes 20 s, polled every half second
    expect(g.world.tick - first).toBeGreaterThanOrEqual(30 * 20);
    expect(g.world.tick - first).toBeLessThanOrEqual(30 * 20 + 20);
    g.run(30 * 80);
    expect(ticksAboard(g, buzz)).toBe(3);
  });

  it('leaves a wreck holding 100 scrap (0.125 of 800)', () => {
    const g = u2050World(1);
    g.make('u2050.Buzzard', FRAY, 500, 500).slots.body?.kill();
    g.run(30);
    expect(wreckOf(of(g, 'u2050.Wreck')[0] as SimObject)!.scrap).toBe(100);
  });
});

describe('Locust Run', () => {
  const scene = () => {
    const g = u2050World(5, undefined, 150);
    const hideout = g.make('u2050.Hideout', FRAY, 100, 800);
    g.world.services.economy.addScience(FRAY, 'u2050.Science_LocustRun');
    g.run(2);
    return { g, hideout };
  };
  const press = (g: U2050World, hideout: SimObject, to: { x: number; y: number }): void => {
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [hideout.id], power: LOCUST, pos: { x: 300, y: 300 }, to } as never);
  };

  it('on a 600 line sends ten Gnats down it that fire their guns at its points and leave', () => {
    const { g, hideout } = scene();
    const targets = [300, 420, 540, 660, 780, 900].map((x) => g.make('u2050.Hauler', KILN, x, 300));
    const before = targets.map(hp);
    press(g, hideout, { x: 900, y: 300 });
    const seen = new Set<number>();
    const ev: SimEvent[] = [];
    for (let i = 0; i < 1200 && (i < 60 || of(g, 'u2050.LocustGnat').length > 0); i++) {
      ev.push(...g.run(1));
      for (const o of of(g, 'u2050.LocustGnat')) seen.add(o.id);
    }
    expect(rejected(ev)).toEqual([]);
    expect(seen.size).toBe(10);
    const fired = ev.filter((e) => e.type === 'weaponDetonated' && (e as { weapon: string }).weapon === 'u2050.Weapon_LocustRunGun');
    expect(fired.length).toBe(21); // a point every 30 along 600, A and B included
    for (const [i, t] of targets.entries()) expect(hp(t), `target ${i}`).toBeLessThan(before[i] as number);
    expect(of(g, 'u2050.LocustGnat')).toHaveLength(0); // all ten left the map
  });

  it('a 700 line is refused and sends nobody; so is a press without the card', () => {
    const { g, hideout } = scene();
    press(g, hideout, { x: 1000, y: 300 });
    expect(rejected(g.run(5))).toEqual(['invalidTarget']);
    expect(of(g, 'u2050.LocustGnat')).toHaveLength(0);
    const bare = u2050World(5, undefined, 150);
    const h2 = bare.make('u2050.Hideout', FRAY, 100, 800);
    bare.run(2);
    press(bare, h2, { x: 900, y: 300 });
    expect(rejected(bare.run(5)).length).toBe(1);
    expect(of(bare, 'u2050.LocustGnat')).toHaveLength(0);
  });
});
