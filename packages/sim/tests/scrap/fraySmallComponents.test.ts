// Fray slice F5 (docs/plans/2050-generals-fray-build.md sections 1.4 and 1.7): `wreckRepair` (the Heap), `campSnare` (the free Snare Post of a Camp) and `tickRestock` (the Buzzard), on the committed 2050
// rules with the components added to existing templates by hand (the unit data comes in later slices). Expected numbers are written out.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { wreckOf } from '../../src/scrap';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const GRANT = 'u2050.Upgrade_GeneralGhostCell'; // F11: the real general; the Camp's component and the free Post are in the committed rules now
const FACTORS = 'test.Upgrade_TickRacks';
const FREE_POST = 'u2050.SnarePostFree';

type Entry = { id: string; components: unknown[] } & Record<string, unknown>;
const entryOf = (files: RulesFiles, id: string): Entry => (files['objects']!.entries as Entry[]).find((e) => e.id === id) as Entry;
const addComponent = (files: RulesFiles, id: string, type: string, config: unknown): void => { entryOf(files, id).components.push({ key: type, type, config, unmapped: [] }); };
const playerUpgrade = (files: RulesFiles, id: string, factors?: Record<string, number>): void => {
  (files['upgrades']!.entries as unknown[]).push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: { factors }, unmapped: [] });
};

const hp = (o: SimObject): number => (o.slots.body as NonNullable<SimObject['slots']['body']>).health;
const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
/** A Ram of Kiln's dies at (x, y): a wreck of 157 scrap. */
function ramWreck(g: U2050World, x: number, y: number): SimObject {
  g.make('u2050.Ram', KILN, x, y).slots.body?.kill();
  g.run(2);
  return wrecks(g)[0] as SimObject;
}

describe('wreckRepair: the Heap', () => {
  const heapWorld = (): U2050World => u2050World(1, (f) => addComponent(f, 'u2050.Ram', 'wreckRepair', { radius: 30, healPercent: 2, scrapPerSecond: 10 }));
  /** A Fray Ram hurt to half health standing `gap` from a wreck of 157 scrap. */
  function layout(gap: number): { g: U2050World; heap: SimObject; wreck: SimObject; max: number } {
    const g = heapWorld();
    const wreck = ramWreck(g, 620, 500);
    const heap = g.make('u2050.Ram', FRAY, 620 - gap, 500);
    const body = heap.slots.body as NonNullable<SimObject['slots']['body']>;
    body.health = body.maxHealth / 2;
    return { g, heap, wreck, max: body.maxHealth };
  }

  it('beside a wreck it heals 2% of its health a second and the wreck drains 10 a second', () => {
    const { g, heap, wreck, max } = layout(25);
    const h0 = hp(heap);
    g.run(30 * 5);
    expect(hp(heap) - h0).toBeCloseTo(max * 0.02 * 5, 5);
    expect(wreckOf(wreck)!.scrap).toBe(157 - 50);
  });

  it('the scrap is lost, not banked', () => {
    const { g } = layout(25);
    g.run(30 * 5);
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(0);
  });

  it('away from a wreck nothing happens', () => {
    const { g, heap, wreck } = layout(300);
    const h0 = hp(heap);
    g.run(30 * 5);
    expect(hp(heap)).toBe(h0);
    expect(wreckOf(wreck)!.scrap).toBe(157);
  });

  it('a full-health Heap leaves the wreck alone', () => {
    const { g, heap, wreck, max } = layout(25);
    (heap.slots.body as NonNullable<SimObject['slots']['body']>).health = max;
    g.run(30 * 5);
    expect(wreckOf(wreck)!.scrap).toBe(157);
  });
});

describe('campSnare: a free Snare Post per Camp', () => {
  const campWorld = (): U2050World => {
    return u2050World(1);
  };
  const posts = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.owner === FRAY && o.template.id === FREE_POST);

  it('a Camp makes one Post, a second Camp a second, under the gating upgrade', () => {
    const g = campWorld();
    g.world.services.economy.addPlayerUpgrade(FRAY, GRANT);
    g.make('u2050.Camp', FRAY, 500, 500);
    expect(posts(g).length).toBe(1);
    g.make('u2050.Camp', FRAY, 900, 900);
    expect(posts(g).length).toBe(2);
  });

  it('without the upgrade a Camp makes none', () => {
    const g = campWorld();
    g.make('u2050.Camp', FRAY, 500, 500);
    expect(posts(g).length).toBe(0);
  });

  it('packing and unpacking a Camp with both Posts alive makes none; a lost Post comes back with the next Camp', () => {
    const g = campWorld();
    g.world.services.economy.addPlayerUpgrade(FRAY, GRANT);
    const camps = (): SimObject[] => g.world.objects().filter((o) => o.owner === FRAY && o.template.id === 'u2050.Camp');
    const press = (o: SimObject, power: string): void => { g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [o.id], power } as never); };
    const ark = g.make('u2050.Ark', FRAY, 1200, 1200);
    press(ark, 'u2050.Ability_ArkUnpack');
    expect(g.until(() => camps().length === 1, 600), 'the Ark unpacked').toBe(true);
    expect(posts(g).length).toBe(1);
    g.make('u2050.Camp', FRAY, 600, 600);
    expect(posts(g).length).toBe(2);
    press(camps().find((c) => c.id !== undefined && c.pos.x > 1000) as SimObject, 'u2050.Ability_CampPack');
    expect(g.until(() => g.world.objects().some((o) => o.owner === FRAY && o.template.id === 'u2050.Ark'), 600), 'the Camp packed').toBe(true);
    press(g.world.objects().find((o) => o.owner === FRAY && o.template.id === 'u2050.Ark') as SimObject, 'u2050.Ability_ArkUnpack');
    expect(g.until(() => camps().length === 2, 600), 'the Ark unpacked again').toBe(true);
    expect(posts(g).length).toBe(2);
    // a lost Post: the next Camp replaces it
    posts(g)[0]!.slots.body?.kill();
    g.run(5);
    expect(posts(g).length).toBe(1);
    g.make('u2050.Camp', FRAY, 1500, 600);
    expect(posts(g).length).toBe(2);
  });
});

describe('tickRestock: the Buzzard', () => {
  const buzzWorld = (factor?: number): U2050World => {
    const g = u2050World(1, (f) => {
      // the Razor's own seats hold one Tick; the Buzzard's data (a later slice) seats three
      (entryOf(f, 'u2050.Razor').components.find((c) => (c as { key: string }).key === 'contain') as { config: { containMax: number } }).config.containMax = 12;
      addComponent(f, 'u2050.Razor', 'tickRestock', { template: 'u2050.Tick', seconds: 20, max: 3, intervalFactor: 'tick.restock' });
      playerUpgrade(f, FACTORS, factor === undefined ? undefined : { 'tick.restock': factor });
    });
    if (factor !== undefined) g.world.services.economy.addPlayerUpgrade(FRAY, FACTORS);
    return g;
  };
  const ticksAboard = (g: U2050World, carrier: SimObject): number => (carrier.slots.contain?.passengers() ?? []).filter((id) => g.world.get(id)?.template.id === 'u2050.Tick').length;
  /** A Razor emptied of Ticks, from which the wait starts. */
  function emptied(factor?: number): { g: U2050World; buzz: SimObject } {
    const g = buzzWorld(factor);
    const buzz = g.make('u2050.Razor', FRAY, 500, 500);
    for (const id of [...(buzz.slots.contain?.passengers() ?? [])]) g.world.destroy(id);
    g.run(1);
    return { g, buzz };
  }

  it('regains one Tick in 20 s, and never above three', () => {
    const { g, buzz } = emptied();
    expect(ticksAboard(g, buzz)).toBe(0);
    g.run(30 * 19);
    expect(ticksAboard(g, buzz), 'not at 19 s').toBe(0);
    g.run(30 * 2);
    expect(ticksAboard(g, buzz), 'one at about 20 s').toBe(1);
    g.run(30 * 20 * 5);
    expect(ticksAboard(g, buzz), 'capped at three').toBe(3);
  });

  it('under tick.restock 0.5 the wait is 10 s', () => {
    const { g, buzz } = emptied(0.5);
    g.run(30 * 9);
    expect(ticksAboard(g, buzz), 'not at 9 s').toBe(0);
    g.run(30 * 2);
    expect(ticksAboard(g, buzz), 'one at about 10 s').toBe(1);
  });
});
