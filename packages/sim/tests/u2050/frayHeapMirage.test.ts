// Fray slice F8 (docs/plans/2050-generals-fray-build.md 1.7): the Heap and the Mirage as committed content (content/packs/u2050-rules), on the real engine parts. Nothing is edited into the rules here:
// the Heap is bought with scrap, fires its heavy scrap cannon and mends itself on a wreck; the Mirage covers a Partisan and its Project makes four Ghosts. Both are `hidden` in
// assignments.json until the Fray generals' cards give them out (no button, `buildable: 'no'`), so a Standard player cannot build them; the training tests open the gate in the rules they run on, as a
// general's card will. Expected numbers are written out.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { decodeSnapshot, encodeSnapshot } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { wreckOf } from '../../src/scrap';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const POWER = 'u2050.Power_Project';

const hp = (o: SimObject): number => (o.slots.body as NonNullable<SimObject['slots']['body']>).health;
const shots = (o: SimObject): number => weaponsOf(o)?.shotsFired ?? 0;
const of = (g: U2050World, template: string): SimObject[] => g.world.objects().filter((o) => o.template.id === template);

type Entry = Record<string, unknown> & { id: string };
/** What a general's card will do: the unit is buildable and the Chop Shop's bar has its train button. */
function unlock(files: RulesFiles): void {
  const objects = files['objects']!.entries as Entry[];
  const commands = files['commands']!.entries as Entry[];
  const sets = files['commandSets']!.entries as { id: string; slots: { slot: number; command: string }[] }[];
  const chop = sets.find((x) => x.id === 'u2050.Set_ChopShop')!;
  for (const [i, name] of ['Heap', 'Mirage'].entries()) {
    objects.find((o) => o.id === `u2050.${name}`)!['buildable'] = 'yes';
    commands.push({ id: `u2050.Cmd_Train${name}`, action: 'unitBuild', object: `u2050.${name}`, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], unmapped: [] });
    chop.slots.push({ slot: 30 + i, command: `u2050.Cmd_Train${name}` });
  }
}

describe('Heap', () => {
  function shop(scrap: number, open: boolean, general = 'Wreckers') {
    const g = u2050World(1, open ? unlock : undefined);
    g.make('u2050.Workshop', FRAY, 200, 200); // the Compound (the Fray tech building): the Heap is a heavy tank
    const workshop = g.make('u2050.ChopShop', FRAY, 400, 400);
    const player = g.world.players[FRAY]!;
    if (open) player.upgrades.add(`u2050.Upgrade_General${general}`); // the general the unit's prerequisites name (F11): one at a time, each has its own cost factors
    if (open) for (const x of ['u2050.Science_Unit_Heap', 'u2050.Science_Unit_Mirage']) player.sciences.add(x); // the card science, as a card will grant it (F12)
    player.money = 5000;
    player.scrap = scrap;
    const queued = (): number => (workshop.slots.production as unknown as { queue: unknown[] }).queue.length;
    const train = (template: string): void => { g.world.enqueue({ type: 'train', player: FRAY, objects: [workshop.id], template, count: 1 } as never); g.run(2); };
    return { g, workshop, player, queued, train };
  }

  it('costs 500 scrap and no money: 600 scrap leaves 100, the money stays 5000, and the Heap rolls out', () => {
    const s = shop(600, true);
    s.train('u2050.Heap');
    expect(s.queued()).toBe(1);
    expect(s.player.scrap).toBe(100);
    expect(s.player.money).toBe(5000);
    expect(s.g.until(() => of(s.g, 'u2050.Heap').length === 1, 900)).toBe(true);
    expect(s.player.money).toBe(5000);
  });

  it('with 400 scrap it is refused and nothing is taken', () => {
    const s = shop(400, true);
    s.train('u2050.Heap');
    expect(s.queued()).toBe(0);
    expect(s.player.scrap).toBe(400);
    expect(s.player.money).toBe(5000);
  });

  it('as the content ships (hidden until the generals give them out) nobody can build the Heap or the Mirage, scrap and money notwithstanding', () => {
    const s = shop(900, false);
    const rules = (loadU2050Files()['objects']!.entries as Entry[]);
    // generals-fray F11: the two are `buildable: yes` now and the gate is the bar: a Standard player's Chop Shop has no train button for them (only a general's swapped bar does)
    expect(rules.find((o) => o.id === 'u2050.Heap')!['buildable']).toBe('yes');
    expect(rules.find((o) => o.id === 'u2050.Mirage')!['buildable']).toBe('yes');
    s.train('u2050.Heap');
    s.train('u2050.Mirage');
    expect(s.queued()).toBe(0);
    expect(s.player.scrap).toBe(900);
    expect(s.player.money).toBe(5000);
  });

  it('the Mirage is bought with money (650 base, 585 under Ghost Cell), not scrap', () => {
    const s = shop(900, true, 'GhostCell');
    s.train('u2050.Mirage');
    expect(s.queued()).toBe(1);
    expect(s.player.money).toBe(5000 - 585); // 650 with Ghost Cell's vehicle tilt, -10% (generals.json cost, F14)
    expect(s.player.scrap).toBe(900);
  });

  it('fires its heavy scrap cannon at an enemy tank in reach and hurts it', () => {
    const g = u2050World(1);
    const heap = g.make('u2050.Heap', FRAY, 500, 500);
    const ram = g.make('u2050.Ram', KILN, 640, 500);
    const ram0 = hp(ram);
    g.run(30 * 6);
    expect(shots(heap)).toBeGreaterThan(0);
    expect(hp(ram)).toBeLessThan(ram0);
  });

  it('heals 2 percent of its 650 health a second on a wreck within 30, and the wreck drains 10 scrap a second', () => {
    const g = u2050World(1);
    g.make('u2050.Ram', KILN, 620, 500).slots.body?.kill();
    g.run(2);
    const wreck = of(g, 'u2050.Wreck')[0] as SimObject;
    expect(wreckOf(wreck)!.scrap).toBe(157);
    const heap = g.make('u2050.Heap', FRAY, 595, 500);
    const body = heap.slots.body as NonNullable<SimObject['slots']['body']>;
    expect(body.maxHealth).toBe(650);
    body.health = 325;
    g.run(30 * 5);
    expect(hp(heap)).toBeCloseTo(325 + 650 * 0.02 * 5, 5);
    expect(wreckOf(wreck)!.scrap).toBe(157 - 50);
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(0);
  });
});

describe('Mirage', () => {
  /** A Mirage at (500,500), a Partisan `dx` east of it, an enemy Flint beyond the Partisan's own range and inside the Flint's. */
  function scene(withMirage: boolean) {
    const g = u2050World(1);
    if (withMirage) g.make('u2050.Mirage', FRAY, 500, 500);
    const partisan = g.make('u2050.Partisan', FRAY, 560, 500);
    const tank = g.make('u2050.Flint', KILN, 710, 500);
    return { g, partisan, tank };
  }

  it('control: with no Mirage the tank opens fire on the Partisan', () => {
    const { g, partisan, tank } = scene(false);
    g.run(120);
    expect(shots(tank)).toBeGreaterThan(0);
    expect(hp(partisan)).toBeLessThan((partisan.slots.body as NonNullable<SimObject['slots']['body']>).maxHealth);
  });

  it('covered by a Mirage the Partisan is a scrap heap to the enemy: no shot at it, a wreck owned by 0 in the enemy snapshot and the Partisan in its owner\'s', () => {
    const { g, partisan, tank } = scene(true);
    g.run(120);
    expect(partisan.slots.disguise?.disguised()?.guise).toBe('wreck');
    expect(shots(tank)).toBe(0);
    expect(hp(partisan)).toBe(85);
    const enemy = decodeSnapshot(encodeSnapshot(g.world, KILN));
    const i = [...enemy.id].indexOf(partisan.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(enemy.templateTable[enemy.template[i] as number]).toBe('u2050.Wreck');
    expect(enemy.owner[i]).toBe(0);
    const own = decodeSnapshot(encodeSnapshot(g.world, FRAY));
    const j = [...own.id].indexOf(partisan.id);
    expect(own.templateTable[own.template[j] as number]).toBe('u2050.Partisan');
  });

  it('Project is ready as soon as the Mirage is built, makes four Ghosts of the Mirage\'s owner where it stands, then reloads for 60 seconds', () => {
    const g = u2050World(1);
    const mirage = g.make('u2050.Mirage', FRAY, 500, 500);
    g.run(2);
    const slot = g.world.powers.slotsOf(mirage).find((s) => s.def.id === POWER)!;
    expect(slot.isReady()).toBe(true); // ready the moment the Mirage is built: no opening 60 s charge (the reload follows a use only)
    expect(of(g, 'u2050.Ghost')).toHaveLength(0);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [mirage.id], power: POWER });
    const events = g.run(2);
    const pressed = g.world.tick;
    expect(events.filter((e) => e.type === 'commandRejected')).toEqual([]);
    const ghosts = of(g, 'u2050.Ghost');
    expect(ghosts).toHaveLength(4);
    expect(ghosts.map((o) => o.owner)).toEqual([FRAY, FRAY, FRAY, FRAY]);
    expect(slot.isReady()).toBe(false);
    expect(g.until(() => slot.isReady(), 3000)).toBe(true);
    expect(g.world.tick - pressed).toBeGreaterThanOrEqual(30 * 60 - 2);
    expect(g.world.tick - pressed).toBeLessThanOrEqual(30 * 60 + 2);
  });
});
