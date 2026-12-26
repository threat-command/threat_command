// `objective` (slice O1, docs/components/objective.md): the hostility of a capturable structure while nobody holds it, what it fires on once held, the weapon-set flag that follows the owner, the
// holder list and the save. The 2050 pack carries no objective yet (slice O4), so each test makes its own: copies of the Sentinel (a turret structure) with the component added, in the test's
// copy of the rules. Positions and numbers are written out by hand: the Sentinel's TurretGun reaches 200 and does 11 every 350 ms, its Lance reaches 240.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject, World } from '../../src';
import { compileContent, createSim, flat, objectiveHolders, realParts, rulesetFromFiles } from '../../src';
import { setStatus } from '../../src/core/status';
import { diffGraphs } from '../../src/persist/diff';
import { partsU2050 } from '../../src/parts/u2050';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const FLAG = 'playerUpgrade';
const GUN = 'u2050.Weapon_TurretGun';
const LANCE = 'u2050.Weapon_SentinelLance';
const CANNON = 'u2050.TestCannon'; // weapons swapped on capture: the gun (range 200) while unheld, the lance (range 240) once held; fires on the holder's enemies
const TOWER = 'u2050.TestTower'; // weapons kept on capture; fires on everyone but the holder's side
const PLAIN = 'u2050.TestPlainTurret'; // a Sentinel copy with no objective component, owned by nobody
const NEVER = 'u2050.TestPeaceful'; // an objective that is not hostile while unheld

/** Player 1 and 2 are enemies, 3 is neutral to 1, 4 is an ally of 1. */
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 4, relation: 'allies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  { index: 4, faction: 'u2050.FactionArgent', color: 4, money: 100000 },
];

interface Entry { id: string; kinds: string[]; weaponSets: unknown[]; components: { key: string; type: string; config?: unknown; unmapped: unknown[] }[] }

/** Adds the test structures to the rules: a Sentinel without its power need, its lattice or its wreck, with the weapon sets and the objective config given. */
function withObjectives(files: RulesFiles): void {
  const objects = files['objects']!.entries as Entry[];
  const sentinel = objects.find((o) => o.id === 'u2050.Sentinel') as Entry;
  const set = (conditions: string[], ref: string): unknown => ({ key: conditions.join(','), conditions, weapons: [{ slot: 'primary', ref }], shareReloadTime: false, lockSharedAcrossSets: false, unmapped: [] });
  const make = (id: string, weaponSets: unknown[], objective: unknown | null): void => {
    const o = structuredClone(sentinel);
    o.id = id;
    o.kinds = o.kinds.filter((k) => k !== 'powered');
    o.weaponSets = weaponSets;
    o.components = o.components.filter((c) => c.type !== 'lattice' && c.type !== 'wreckOnDeath' && c.type !== 'upgrade.armorSet');
    if (objective !== null) o.components.push({ key: 'objective', type: 'objective', config: objective, unmapped: [] });
    objects.push(o);
  };
  make(CANNON, [set([], GUN), set([FLAG], LANCE)], { role: 'cannon', hostileWhileUnheld: true, hostileWhenHeld: 'enemies', heldWeaponSetFlag: FLAG });
  make(TOWER, [set([], GUN)], { role: 'droneTower', hostileWhileUnheld: true, hostileWhenHeld: 'nonAllies', heldWeaponSetFlag: null });
  make(PLAIN, [set([], GUN)], null);
  make(NEVER, [set([], GUN)], { role: 'solar', hostileWhileUnheld: false, heldWeaponSetFlag: null });
}

const world = (extra?: (files: RulesFiles) => void): U2050World => u2050World(3, (files) => { withObjectives(files); extra?.(files); }, 300, undefined, PLAYERS);

const AT = { x: 1500, y: 1500 };
/** One unarmed Tinker of each player, 100 from the structure at (1500, 1500), each on its own side. */
function tinkers(g: U2050World): Record<1 | 2 | 3 | 4, SimObject> {
  const at = (owner: number, dx: number, dy: number): SimObject => g.world.create('u2050.Tinker', owner, { x: AT.x + dx, y: AT.y + dy, z: 0 }, 0);
  return { 1: at(1, 100, 0), 2: at(2, -100, 0), 3: at(3, 0, 100), 4: at(4, 0, -100) };
}

/** Which of the players 1 to 4 the structure would pick for itself within 200 (each asked alone, so the nearest does not hide the rest). */
function picks(g: U2050World, seeker: SimObject, range = 200): number[] {
  const t = g.world.services.combat.targeting;
  return [1, 2, 3, 4].filter((p) => t.find(seeker, range, { filter: (o) => o.owner === p }) !== null);
}

describe('hostile while unheld', () => {
  it('an unheld objective picks the units of every player, though it is nobody\'s enemy', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    tinkers(g);
    expect(picks(g, cannon)).toEqual([1, 2, 3, 4]);
    expect(g.world.relationship(0, 1)).toBe('neutral');
  });

  it('it picks the nearest unit of whoever is closest, whatever the owner', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    const t = tinkers(g);
    g.world.create('u2050.Tinker', 2, { x: AT.x - 150, y: AT.y, z: 0 }, 0);
    expect(g.world.services.combat.targeting.find(cannon, 200)?.id).toBe(t[1].id); // ties at 100 go to the lowest id
    t[1].pos.x = AT.x + 190;
    expect(g.world.services.combat.targeting.find(cannon, 200)?.id).toBe(t[2].id);
  });

  it('it picks structures as well as units, and never another objective or anything of player 0', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    g.make('u2050.Depot', 3, AT.x + 80, AT.y);
    g.make(NEVER, 0, AT.x + 40, AT.y);
    g.make('u2050.Depot', 0, AT.x, AT.y + 60);
    const found = g.world.services.combat.targeting.find(cannon, 200);
    expect(found?.template.id).toBe('u2050.Depot');
    expect(found?.owner).toBe(3);
  });

  it('an objective with hostileWhileUnheld off, and a plain neutral turret, pick nobody', () => {
    const g = world();
    const peaceful = g.make(NEVER, 0, AT.x, AT.y);
    const plain = g.make(PLAIN, 0, AT.x + 10, AT.y);
    tinkers(g);
    expect(picks(g, peaceful)).toEqual([]);
    expect(picks(g, plain)).toEqual([]);
  });

  it('an enemy turret of a player is not changed: it picks its enemies and nobody else', () => {
    const g = world();
    const turret = g.make(PLAIN, 1, AT.x, AT.y);
    tinkers(g);
    expect(picks(g, turret)).toEqual([2]);
  });

  it('a stealthed unit that no one has detected is not picked; once detected it is', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    const t = tinkers(g);
    setStatus(t[3].status, 'stealthed');
    expect(picks(g, cannon)).toEqual([1, 2, 4]);
    setStatus(t[3].status, 'detected');
    expect(picks(g, cannon)).toEqual([1, 2, 3, 4]);
  });

  it('a unit standing under a base shield is not picked, one outside it is', () => {
    const g = world();
    const bunker = g.make('u2050.CommandBunker', 2, AT.x, AT.y + 250); // shield radius 400
    g.world.enqueue({ type: 'debug.setUpgrade', player: 2, objects: [bunker.id], upgrade: 'u2050.Upgrade_BaseStealth', on: true });
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    const inside = g.world.create('u2050.Tinker', 1, { x: AT.x + 100, y: AT.y, z: 0 }, 0); // 269 from the bunker
    const outside = g.world.create('u2050.Tinker', 3, { x: AT.x, y: AT.y - 180, z: 0 }, 0); // 430 from the bunker
    g.run(2);
    expect(g.world.vision.shields?.().length).toBe(1);
    const t = g.world.services.combat.targeting;
    expect(t.find(cannon, 200, { filter: (o) => o.id === inside.id })).toBeNull();
    expect(t.find(cannon, 200, { filter: (o) => o.id === outside.id })?.id).toBe(outside.id);
  });
});

describe('held', () => {
  it('a cannon held by player 1 picks only player 1\'s enemies: not player 1, its ally, or a player neutral to it', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    tinkers(g);
    expect(g.world.changeOwner(cannon, 1, 'capture')).toBe(true);
    expect(picks(g, cannon)).toEqual([2]);
  });

  it('a tower held by player 1 picks everyone but player 1 and its ally: the enemy and the player neutral to it', () => {
    const g = world();
    const tower = g.make(TOWER, 0, AT.x, AT.y);
    tinkers(g);
    expect(picks(g, tower)).toEqual([1, 2, 3, 4]); // unheld: everyone
    g.world.changeOwner(tower, 1, 'capture');
    expect(picks(g, tower)).toEqual([2, 3]);
    g.world.changeOwner(tower, 2, 'capture'); // recaptured: the new holder's side is spared
    expect(picks(g, tower)).toEqual([1, 3, 4]);
    g.world.changeOwner(tower, 0, 'revert'); // and back to everyone
    expect(picks(g, tower)).toEqual([1, 2, 3, 4]);
  });
});

describe('the weapon-set flag follows the owner', () => {
  const flagged = (o: SimObject): boolean => o.slots.weapons?.hasWeaponSetCondition?.(FLAG) === true;

  it('the cannon: off while unheld (gun, range 200), on while held (lance, range 240), off again on a revert', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    g.run(2);
    expect(flagged(cannon)).toBe(false);
    const gunRange = cannon.slots.weapons?.maxRange() as number;
    expect(gunRange).toBeGreaterThan(190);
    expect(gunRange).toBeLessThanOrEqual(200);
    g.world.changeOwner(cannon, 1, 'capture');
    expect(flagged(cannon)).toBe(true);
    expect(cannon.slots.weapons?.maxRange()).toBeGreaterThan(gunRange + 30);
    g.world.changeOwner(cannon, 2, 'capture');
    expect(flagged(cannon)).toBe(true);
    g.world.changeOwner(cannon, 0, 'revert');
    expect(flagged(cannon)).toBe(false);
    expect(cannon.slots.weapons?.maxRange()).toBe(gunRange);
  });

  it('an objective made with an owner starts on the right set', () => {
    const g = world();
    const held = g.make(CANNON, 3, AT.x, AT.y);
    g.run(2);
    expect(flagged(held)).toBe(true);
    expect(held.slots.weapons?.maxRange()).toBeGreaterThan(230);
  });

  it('the tower names no flag: its weapons stay the same across a capture', () => {
    const g = world();
    const tower = g.make(TOWER, 0, AT.x, AT.y);
    g.run(2);
    const before = tower.slots.weapons?.maxRange();
    g.world.changeOwner(tower, 1, 'capture');
    expect(flagged(tower)).toBe(false);
    expect(tower.slots.weapons?.maxRange()).toBe(before);
  });
});

describe('firing, end to end', () => {
  const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

  /** The cannon fires on the nearer of two Depots (player 1's at 100, player 2's at 120), is captured by player 1 mid-engagement, and then fires on player 2's alone. */
  it('an unheld cannon shoots a depot of player 1; once player 1 holds it that depot is left alone and the enemy\'s is shot', () => {
    const g = world();
    const cannon = g.make(CANNON, 0, AT.x, AT.y);
    const mine = g.make('u2050.Depot', 1, AT.x + 100, AT.y);
    const foe = g.make('u2050.Depot', 2, AT.x - 120, AT.y);
    g.run(90);
    expect(hp(mine)).toBeLessThan(1100);
    expect(hp(foe)).toBe(1100);
    g.world.changeOwner(cannon, 1, 'capture');
    g.run(30); // shots already in the air still land
    const frozen = hp(mine);
    g.run(240);
    expect(hp(mine)).toBe(frozen);
    expect(hp(foe)).toBeLessThan(1100);
  });

  it('a tower held by player 1 keeps shooting: a depot of a player neutral to it, never its own', () => {
    const g = world();
    const tower = g.make(TOWER, 0, AT.x, AT.y);
    const mine = g.make('u2050.Depot', 1, AT.x + 100, AT.y);
    const other = g.make('u2050.Depot', 3, AT.x - 120, AT.y);
    g.run(60);
    g.world.changeOwner(tower, 1, 'capture');
    g.run(30);
    const frozen = hp(mine);
    g.run(240);
    expect(hp(mine)).toBe(frozen);
    expect(hp(other)).toBeLessThan(1100);
  });
});

describe('objectiveHolders', () => {
  it('lists every objective with its owner, in ascending id, and follows a capture; a plain structure is not listed', () => {
    const g = world();
    const a = g.make(CANNON, 0, 500, 500);
    g.make(PLAIN, 0, 600, 500);
    const b = g.make(TOWER, 2, 700, 500);
    const c = g.make(NEVER, 0, 800, 500);
    expect(objectiveHolders(g.world)).toEqual([
      { id: a.id, template: CANNON, role: 'cannon', owner: 0 },
      { id: b.id, template: TOWER, role: 'droneTower', owner: 2 },
      { id: c.id, template: NEVER, role: 'solar', owner: 0 },
    ]);
    g.world.changeOwner(c, 3, 'capture');
    expect(objectiveHolders(g.world).map((h) => h.owner)).toEqual([0, 2, 3]);
  });

  it('a world with no objective lists none', () => {
    expect(objectiveHolders(u2050World(1).world)).toEqual([]);
  });
});

describe('the gate', () => {
  it('a ruleset with no objective registers no factory for it; one that has one does', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    // the 2050 pack now carries the neutral structures (O4), so take their component out to get a ruleset that has none
    const bare = loadU2050Files();
    for (const o of bare['objects']!.entries as Entry[]) o.components = o.components.filter((c) => c.type !== 'objective');
    expect(types(compileContent(rulesetFromFiles(bare)))).not.toContain('objective');
    const files = loadU2050Files();
    withObjectives(files);
    expect(types(compileContent(rulesetFromFiles(files)))).toContain('objective');
  });
});

describe('save and reload with a held cannon mid-fight', () => {
  const hex = (n: number): string => (n >>> 0).toString(16);
  function build(): { world: World; cannon: SimObject } {
    const files = loadU2050Files();
    withObjectives(files);
    const content = compileContent(rulesetFromFiles(files));
    const map = flat(300, 300, 0);
    const parts = realParts(map, content);
    const w = createSim({ seed: 3, content: parts.content ?? content, map, players: PLAYERS, factories: parts.factories, services: parts.services, debugCommands: true });
    parts.bind?.(w);
    const make = (template: string, owner: number, x: number, y: number): SimObject => {
      const o = w.create(template, owner, { x, y, z: 0 }, 0);
      w.buildComplete(o);
      return o;
    };
    const cannon = make(CANNON, 0, AT.x, AT.y);
    make('u2050.Depot', 1, AT.x + 100, AT.y);
    make('u2050.Depot', 2, AT.x - 120, AT.y);
    return { world: w, cannon };
  }

  it('the restored game agrees tick for tick and state for state', () => {
    const a = build();
    for (let i = 0; i < 90; i++) a.world.step();
    a.world.changeOwner(a.cannon, 1, 'capture');
    for (let i = 0; i < 60; i++) a.world.step();
    const cp = a.world.checkpoint();
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
    expect(t.world.get(a.cannon.id)?.owner).toBe(1);
    expect(t.world.get(a.cannon.id)?.slots.weapons?.hasWeaponSetCondition?.(FLAG)).toBe(true);
    for (let i = 0; i < 200; i++) {
      a.world.step();
      t.world.step();
      expect(hex(t.world.hash())).toBe(hex(a.world.hash()));
    }
    const ca = a.world.checkpoint();
    const cb = t.world.checkpoint();
    expect(diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals)).toBeNull();
  });
});
