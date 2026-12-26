// The war factory role of `objective` (slice O3, docs/components/objective.md): a held factory makes its holder's faction group every period and sends it to the rally point; an unheld one makes
// nothing; a new holder starts the clock over and gets its own faction's group; a general's entry wins over the faction default; a save made in the middle of a period restores to the same
// next group. The 2050 pack carries no factory yet (slice O4), so each test makes its own in its copy of the rules: a Sentinel with its weapons taken off, a production exit and the component.
import { describe, expect, it } from 'vitest';
import type { MapSource, PlayerSetup, SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { PATH_CELL_CLEAR, PATH_CELL_TYPE_MASK } from '../../src';
import { cellTypeAt } from '../../src/construction/queries';
import { buildMap } from '../../src/map/synthetic';
import { hasCondition } from '../../src/core/status';
import { FACTORY_DOOR_TICKS } from '../../src/objectives/factory';
import { diffGraphs } from '../../src/persist/diff';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';
import { stackedPairs } from '../fixtures/stacking';

const FACTORY = 'u2050.TestFactory'; // the four faction groups of the design note, with a Skyward-like general on Argent's row
const BARE = 'u2050.TestFactoryNoExit'; // the same with no production exit
const GENERAL = 'u2050.Upgrade_GeneralTest';
const PERIOD = 60 * 30;
const AT = { x: 1500, y: 1500 };

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000 },
  { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  { index: 4, faction: 'u2050.FactionNullDirective', color: 4, money: 100000 },
];

const groups = (...g: [string, number][]): unknown[] => g.map(([t, count]) => ({ template: `u2050.${t}`, count }));
const SPAWNS = [
  { faction: 'u2050.FactionArgent', default: groups(['Warden', 2], ['Dart', 1]), byGeneral: [{ general: GENERAL, groups: groups(['Warden', 1], ['Kite', 1]) }] },
  { faction: 'u2050.FactionKiln', default: groups(['Levy', 3], ['Hark', 1]), byGeneral: [] },
  { faction: 'u2050.FactionFray', default: groups(['Partisan', 4], ['Razor', 1]), byGeneral: [] },
  { faction: 'u2050.FactionNullDirective', default: groups(['Stalker', 4], ['Ripper', 2]), byGeneral: [] },
];

interface Entry { id: string; kinds: string[]; weaponSets: unknown[]; components: { key: string; type: string; config?: unknown; unmapped: unknown[] }[] }

function withFactories(files: RulesFiles, spawns: unknown[] = SPAWNS, period: number | undefined = undefined): void {
  const objects = files['objects']!.entries as Entry[];
  const sentinel = objects.find((o) => o.id === 'u2050.Sentinel') as Entry;
  for (const [id, exit] of [[FACTORY, true], [BARE, false]] as const) {
    const o = structuredClone(sentinel);
    o.id = id;
    o.kinds = o.kinds.filter((k) => k !== 'powered' && k !== 'canAttack' && k !== 'fsBaseDefense');
    o.weaponSets = [];
    o.components = o.components.filter((c) => c.type !== 'lattice' && c.type !== 'wreckOnDeath' && c.type !== 'upgrade.armorSet');
    o.components.push({ key: 'objective', type: 'objective', config: { role: 'factory', hostileWhileUnheld: false, heldWeaponSetFlag: null, ...(period === undefined ? {} : { periodSeconds: period }), spawns }, unmapped: [] });
    if (exit) o.components.push({ key: 'exit', type: 'productionExit.default', config: { unitCreatePoint: { x: 50, y: 0, z: 0 }, naturalRallyPoint: { x: 90, y: 0, z: 0 } }, unmapped: [] });
    objects.push(o);
  }
}

const world = (spawns?: unknown[], mapOf?: (size: number) => MapSource, period?: number): U2050World => u2050World(3, (f) => withFactories(f, spawns, period), 300, undefined, PLAYERS, mapOf);

/** What the factory has sent, by template id, in id order. */
const sent = (g: U2050World, factory: SimObject): SimObject[] => g.world.objects().filter((o) => o.producer === factory.id);
const names = (objs: SimObject[]): string[] => objs.map((o) => o.template.id.replace('u2050.', '')).sort();

const ARGENT_GROUP = ['Dart', 'Warden', 'Warden'];
const KILN_GROUP = ['Hark', 'Levy', 'Levy', 'Levy'];

describe('a held factory', () => {
  it('sends the holder\'s faction group when the period is out, and again every period', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y); // held from tick 0: its first update, at tick 1, starts the clock
    g.run(PERIOD);
    expect(g.world.tick).toBe(1800);
    expect(sent(g, f)).toEqual([]);
    g.run(1);
    expect(names(sent(g, f))).toEqual(ARGENT_GROUP);
    expect(sent(g, f).every((u) => u.owner === 1)).toBe(true);
    g.run(PERIOD - 1);
    expect(sent(g, f).length).toBe(3);
    g.run(1);
    expect(g.world.tick).toBe(3601);
    expect(names(sent(g, f))).toEqual([...ARGENT_GROUP, ...ARGENT_GROUP].sort());
  });

  it('takes its period from the config, and each faction gets its own group', () => {
    const g = world(undefined, undefined, 10);
    const fs = [1, 2, 3, 4].map((p) => g.make(FACTORY, p, AT.x + p * 300, AT.y));
    g.run(10 * 30 + 3);
    expect(fs.map((f) => names(sent(g, f)))).toEqual([
      ARGENT_GROUP, KILN_GROUP, ['Partisan', 'Partisan', 'Partisan', 'Partisan', 'Razor'], ['Ripper', 'Ripper', 'Stalker', 'Stalker', 'Stalker', 'Stalker'],
    ]);
  });

  it('matches a faction row written with the side name', () => {
    const rows = [{ faction: 'u2050.kiln', default: groups(['Levy', 2]), byGeneral: [] }];
    const g = world(rows, undefined, 10);
    const f = g.make(FACTORY, 2, AT.x, AT.y);
    const nobody = g.make(FACTORY, 1, AT.x + 400, AT.y);
    g.run(10 * 30 + 3);
    expect(names(sent(g, f))).toEqual(['Levy', 'Levy']);
    expect(sent(g, nobody)).toEqual([]); // no row for Argent
  });
});

describe('an unheld factory', () => {
  it('makes nothing, however long it waits', () => {
    const g = world();
    const f = g.make(FACTORY, 0, AT.x, AT.y);
    const before = g.world.objects().length;
    g.run(PERIOD * 3 + 50);
    expect(g.world.objects().length).toBe(before);
    expect(sent(g, f)).toEqual([]);
  });

  it('a holder that is eliminated (the structure reverts to player 0) stops it; the next holder starts a new clock', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    g.run(1000);
    g.world.changeOwner(f, 0, 'revert');
    g.run(PERIOD * 2);
    expect(sent(g, f)).toEqual([]);
    g.world.changeOwner(f, 2, 'capture');
    g.run(PERIOD - 1);
    expect(sent(g, f)).toEqual([]);
    g.run(1);
    expect(names(sent(g, f))).toEqual(KILN_GROUP);
  });
});

describe('the door', () => {
  const open = (f: SimObject): boolean => hasCondition(f.conditions, 'door1Opening');
  /** Steps to the tick the door goes up and returns that tick. */
  function toDoor(g: U2050World, f: SimObject): number {
    for (let i = 0; i < PERIOD + 10 && !open(f); i++) g.run(1);
    return g.world.tick;
  }

  it('is shut until a release, goes up with the group and drops 145 ticks later, every period', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    g.run(PERIOD);
    expect(open(f)).toBe(false);
    expect(sent(g, f)).toEqual([]);
    const up = toDoor(g, f);
    expect(sent(g, f).length).toBe(3); // the door and the group come on the same tick
    g.run(FACTORY_DOOR_TICKS - 1);
    expect(open(f)).toBe(true);
    g.run(1);
    expect(g.world.tick).toBe(up + FACTORY_DOOR_TICKS);
    expect(open(f)).toBe(false);
    g.run(PERIOD - FACTORY_DOOR_TICKS - 1);
    expect(open(f)).toBe(false);
    g.run(1); // the second group, a period after the first
    expect(g.world.tick).toBe(up + PERIOD);
    expect(open(f)).toBe(true);
    expect(sent(g, f).length).toBe(6);
  });

  it('a period shorter than the clip still shuts the door between two releases, so the art plays it once each time', () => {
    const g = world(undefined, undefined, 3); // 90 ticks, under the 145 of the clip
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    const log: string[] = [];
    let was = false;
    for (let i = 0; i < 90 * 3 + 5; i++) {
      g.run(1);
      if (open(f) !== was) { was = open(f); log.push(`${g.world.tick} ${was ? 'up' : 'down'}`); }
    }
    // the first group at tick 91 (the clock starts at the first update, tick 1), then down a tick before the next at 181, up again with it
    expect(log).toEqual(['91 up', '180 down', '181 up', '270 down', '271 up']);
  });

  it('is not raised by a factory that makes nothing: no row for the holder\'s faction', () => {
    const g = world([{ faction: 'u2050.FactionKiln', default: groups(['Levy', 2]), byGeneral: [] }], undefined, 10);
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    for (let i = 0; i < 10 * 30 * 3; i++) { g.run(1); expect(open(f)).toBe(false); }
  });

  it('shuts at once when the holder is eliminated and the structure goes back to player 0', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    toDoor(g, f);
    g.run(20);
    expect(open(f)).toBe(true);
    g.world.changeOwner(f, 0, 'revert');
    g.run(2);
    expect(open(f)).toBe(false);
    g.run(PERIOD * 2);
    expect(open(f)).toBe(false);
  });

  it('a recapture while it is up leaves it to drop on its own tick', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    const up = toDoor(g, f);
    g.run(20);
    g.world.changeOwner(f, 2, 'capture');
    g.run(FACTORY_DOOR_TICKS - 20 - 1);
    expect(open(f)).toBe(true);
    g.run(1);
    expect(g.world.tick).toBe(up + FACTORY_DOOR_TICKS);
    expect(open(f)).toBe(false);
  });
});

describe('capture and recapture', () => {
  it('a capture starts the clock; a recapture mid-period switches the faction and starts it over', () => {
    const g = world();
    const f = g.make(FACTORY, 0, AT.x, AT.y);
    g.run(500);
    g.world.changeOwner(f, 1, 'capture');
    g.run(1000);
    g.world.changeOwner(f, 2, 'capture'); // 1000 ticks into player 1's period
    g.run(800); // 1800 after the first capture: player 1's group would be out by now if the clock had not restarted
    expect(sent(g, f)).toEqual([]);
    g.run(PERIOD - 800 - 1);
    expect(sent(g, f)).toEqual([]);
    g.run(1);
    expect(names(sent(g, f))).toEqual(KILN_GROUP);
    expect(sent(g, f).every((u) => u.owner === 2)).toBe(true);
  });

  it('after a recapture the units already sent stay with the player who got them', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    g.run(PERIOD + 5);
    const first = sent(g, f).map((u) => u.id);
    expect(first.length).toBe(3);
    g.world.changeOwner(f, 2, 'capture');
    g.run(PERIOD + 5);
    expect(sent(g, f).filter((u) => first.includes(u.id)).every((u) => u.owner === 1)).toBe(true);
    expect(sent(g, f).filter((u) => !first.includes(u.id)).every((u) => u.owner === 2)).toBe(true);
    expect(sent(g, f).length).toBe(3 + 4);
  });
});

describe('a general\'s group', () => {
  it('the entry of the general whose upgrade the holder owns wins; a holder without it gets the default', () => {
    const g = world();
    g.world.players[1]!.upgrades.add(GENERAL);
    const mine = g.make(FACTORY, 1, AT.x, AT.y);
    const other = g.make(FACTORY, 4, AT.x + 400, AT.y); // Null Directive has no entry
    g.run(PERIOD + 3);
    expect(names(sent(g, mine))).toEqual(['Kite', 'Warden']);
    expect(names(sent(g, other)).length).toBe(6);
  });

  it('a second Argent player without the upgrade gets the default, and an empty entry means nothing', () => {
    const rows = [{ faction: 'u2050.FactionArgent', default: groups(['Warden', 2], ['Dart', 1]), byGeneral: [{ general: GENERAL, groups: [] }] }];
    const g = world(rows);
    const plain = g.make(FACTORY, 1, AT.x, AT.y);
    const general = g.make(FACTORY, 1, AT.x + 400, AT.y);
    g.world.players[1]!.upgrades.add(GENERAL);
    g.run(PERIOD + 3);
    // both factories belong to the same player, so both read the upgrade at the moment they release
    expect(sent(g, plain)).toEqual([]);
    expect(sent(g, general)).toEqual([]);
    g.world.players[1]!.upgrades.delete(GENERAL);
    g.run(PERIOD);
    expect(names(sent(g, plain))).toEqual(ARGENT_GROUP);
  });
});

describe('where the group stands', () => {
  it('with a rally point set the units walk to it; without one they stay beside the factory', () => {
    const g = world();
    const f = g.make(FACTORY, 1, AT.x, AT.y);
    const rally = { x: AT.x + 300, y: AT.y + 200 };
    f.slots.exit!.setRally(rally);
    const g2 = world();
    const f2 = g2.make(FACTORY, 1, AT.x, AT.y);
    g.run(PERIOD + 600);
    g2.run(PERIOD + 600);
    const near = sent(g, f).map((u) => Math.hypot(u.pos.x - rally.x, u.pos.y - rally.y));
    expect(near.length).toBe(3);
    expect(Math.max(...near)).toBeLessThan(60);
    const beside = sent(g2, f2).map((u) => Math.hypot(u.pos.x - AT.x, u.pos.y - AT.y));
    expect(Math.max(...beside)).toBeLessThan(200);
    expect(stackedPairs(sent(g, f))).toEqual([]);
    expect(stackedPairs(sent(g2, f2))).toEqual([]);
  });

  it('a factory with no production exit sets the units down beside it, apart', () => {
    const g = world(undefined, undefined, 5);
    const f = g.make(BARE, 3, AT.x, AT.y);
    g.run(5 * 30 + 3);
    const units = sent(g, f);
    expect(units.length).toBe(5);
    expect(stackedPairs(units)).toEqual([]);
    expect(Math.max(...units.map((u) => Math.hypot(u.pos.x - AT.x, u.pos.y - AT.y)))).toBeLessThan(200);
  });

  it('beside water the units stand on plain ground and not on one another', () => {
    // a lake begins 60 east of the factory, where the exit would put the units
    const lake = (size: number): MapSource => buildMap(size, size, () => 0, { water: [{ polygon: [{ x: 1560, y: 1300 }, { x: 1800, y: 1300 }, { x: 1800, y: 1700 }, { x: 1560, y: 1700 }], height: 5 }] });
    const g = world(undefined, lake, 5);
    const f = g.make(FACTORY, 4, AT.x, AT.y);
    g.run(5 * 30 + 3);
    const units = sent(g, f);
    expect(units.length).toBe(6);
    expect(stackedPairs(units)).toEqual([]);
    const blocked = units.filter((u) => (((cellTypeAt(g.world, u.pos.x, u.pos.y) ?? 0) & PATH_CELL_TYPE_MASK) !== PATH_CELL_CLEAR));
    expect(blocked.map((u) => u.id)).toEqual([]);
  });
});

describe('a save made in the middle of a period', () => {
  const hex = (n: number): string => (n >>> 0).toString(16);
  function build(): { world: World; factory: SimObject } {
    const files = loadU2050Files();
    withFactories(files);
    const content = compileContent(rulesetFromFiles(files));
    const map = flat(300, 300, 0);
    const parts = realParts(map, content);
    const w = createSim({ seed: 3, content: parts.content ?? content, map, players: PLAYERS, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(w);
    const factory = w.create(FACTORY, 0, { x: AT.x, y: AT.y, z: 0 }, 0);
    w.buildComplete(factory);
    return { world: w, factory };
  }
  const count = (w: World, f: SimObject): number => w.objects().filter((o) => o.producer === f.id).length;

  it('a save made while the door is up restores with it up and drops it on the same tick', () => {
    const a = build();
    a.world.changeOwner(a.factory, 1, 'capture');
    const door = (w: World, f: SimObject): boolean => hasCondition(f.conditions, 'door1Opening');
    for (let i = 0; i < PERIOD + 50 && !door(a.world, a.factory); i++) a.world.step();
    expect(door(a.world, a.factory)).toBe(true);
    for (let i = 0; i < 40; i++) a.world.step();
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(a.world.checkpoint())), { skipHashCheck: true });
    const tf = t.world.get(a.factory.id)!;
    expect(door(t.world, tf)).toBe(true);
    expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
    let dropped = -1;
    for (let i = 0; i < FACTORY_DOOR_TICKS; i++) {
      a.world.step();
      t.world.step();
      expect(door(t.world, tf)).toBe(door(a.world, a.factory));
      expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
      if (dropped < 0 && !door(a.world, a.factory)) dropped = i;
    }
    expect(dropped).toBe(FACTORY_DOOR_TICKS - 40 - 1);
  });

  it('restores to the same hashes and the same next group, and an unheld one stays quiet', () => {
    const a = build();
    for (let i = 0; i < 100; i++) a.world.step();
    a.world.changeOwner(a.factory, 1, 'capture');
    for (let i = 0; i < 700; i++) a.world.step();
    expect(count(a.world, a.factory)).toBe(0);
    const cp = a.world.checkpoint();
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
    expect(t.world.get(a.factory.id)?.owner).toBe(1);

    // the hash holds the clock: a factory taken 300 ticks later hashes differently at the same tick
    const late = build();
    for (let i = 0; i < 400; i++) late.world.step();
    late.world.changeOwner(late.factory, 1, 'capture');
    for (let i = 0; i < 400; i++) late.world.step();
    expect(late.world.tick).toBe(a.world.tick);
    expect(hex(late.world.hash())).not.toBe(hex(a.world.hash()));

    let firstA = -1;
    let firstT = -1;
    for (let i = 0; i < 1300; i++) {
      a.world.step();
      t.world.step();
      if (firstA < 0 && count(a.world, a.factory) > 0) firstA = a.world.tick;
      if (firstT < 0 && count(t.world, t.world.get(a.factory.id)!) > 0) firstT = t.world.tick;
      expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
    }
    expect(firstA).toBeGreaterThan(0);
    expect(firstT).toBe(firstA);
    expect(count(t.world, t.world.get(a.factory.id)!)).toBe(3);
    const ca = a.world.checkpoint();
    const cb = t.world.checkpoint();
    expect(diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals)).toBeNull();
  });
});
