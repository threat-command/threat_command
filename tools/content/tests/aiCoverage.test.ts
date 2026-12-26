// The build-order coverage check (docs/plans/2050-ai-roster-d2.md): a buildable object or purchasable science must be in the faction's plan or listed with a reason. Fixture tests show each of the
// three failures (named nowhere, named and exempted, a card nobody buys) and the real build orders pass.
import { describe, expect, it } from 'vitest';
import type { BuildOrder } from '../build-ai';
import { coverageProblemsOf, purchasableUpgradesOf, slugsNamedBy, upgradesBoughtBy } from '../ai-coverage';
import type { CoverageInput } from '../ai-coverage';
import { toolchain } from './helpers';

const obj = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: `u2050.${id}`, faction: 'u2050.FactionZed', category: 'unit', buildable: 'yes', ...over });
const sci = (id: string, cost: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: `u2050.Science_${id}`, purchaseCost: cost, prerequisites: ['u2050.Science_Zed'], ...over });
const order = (over: Partial<BuildOrder> = {}): BuildOrder => ({
  schema: 'gen.build-order/0', faction: 'zed', draft: true, center: [0, 0], radius: 100,
  buildList: [{ slug: 'hub', pos: [0, 0], angleDeg: 0 }], steps: [{ name: 'Barracks', slug: 'barracks', below: 1 }], defense: { slug: 'turret', afterEscalation: 4, creditsAtMost: 9000 },
  teams: [{ name: 'Squad', units: [{ slug: 'rifle', min: 1, max: 2 }], priority: 5, maxInstances: 1, wave: 'any' }],
  sciences: ['Alpha', 'Beta'], ...over,
});
const input = (o: BuildOrder): CoverageInput => ({
  faction: 'zed', factionId: 'u2050.FactionZed', order: o,
  idOfSlug: new Map(['hub', 'barracks', 'turret', 'rifle', 'tank', 'wall', 'worker', 'jet'].map((s) => [s, `u2050.${s[0]!.toUpperCase()}${s.slice(1)}`])),
  engineOrdered: ['u2050.Worker'],
  objects: [obj('Hub', { category: 'structure' }), obj('Barracks', { category: 'structure' }), obj('Turret', { category: 'structure' }), obj('Rifle'), obj('Tank'), obj('Wall', { category: 'structure' }), obj('Worker'), obj('Jet', { buildable: 'no' }), obj('Other', { faction: 'u2050.FactionYou' })],
  docUpgrades: ['Base Stealth', 'Tow Winch', 'Gap Kit', 'Hacker Uplink', 'Cloak', 'Old Idea'], unbuyableUpgrades: ['Old Idea', 'Mode Defensive'],
  upgrades: ['BaseStealth', 'TowWinch', 'GapKit', 'HackerUplink', 'Cloak', 'OldIdea', 'ModeDefensive'].map((n) => ({ id: `u2050.Upgrade_${n}`, type: n === 'BaseStealth' || n === 'GapKit' ? 'object' : 'player' })),
  sciences: [sci('Alpha', 1), sci('Beta', 1), sci('Gamma', 1), sci('Rank2', 0), sci('Foreign', 1, { prerequisites: ['u2050.Science_You'] })],
});

describe('the build-order coverage check, on a fixture', () => {
  const complete = order({
    notBuilt: [{ slug: 'tank', reason: 'later' }, { slug: 'wall', reason: 'later' }], notBought: [{ science: 'Gamma', reason: 'later' }],
    upgrades: [{ name: 'Base Stealth', structure: 'hub', object: true, creditsAtLeast: 1500 }, { name: 'Tow Winch', structure: 'barracks', creditsAtLeast: 1500 }],
    kits: { defaults: [{ unit: 'rifle', kits: ['Gap Kit'] }] }, notBoughtUpgrades: [{ upgrade: 'Hacker Uplink', reason: 'no hackers' }, { upgrade: 'Cloak', reason: 'later' }],
  });

  it('passes when everything buildable is named or listed and every card is bought or listed', () => {
    expect(coverageProblemsOf(input(complete))).toEqual([]);
    // the builder and harvester the engine orders (Worker), a hidden object (Jet), another faction's object and a free rank science need nothing
    expect([...slugsNamedBy(complete)].sort()).toEqual(['barracks', 'hub', 'rifle', 'turret']);
  });
  it('(a) fails, naming the slug, when a buildable object is named nowhere and not in notBuilt', () => {
    expect(coverageProblemsOf(input({ ...complete, notBuilt: [{ slug: 'wall', reason: 'later' }] }))).toEqual([expect.stringContaining('"tank" is buildable but named nowhere')]);
    // a wall named in `walls` is covered
    expect(coverageProblemsOf(input({ ...complete, notBuilt: [{ slug: 'tank', reason: 'later' }], walls: [{ slug: 'wall', count: 2, afterEscalation: 8, creditsAtLeast: 1000 }] }))).toEqual([]);
  });
  it('(b) fails when a slug is both named in the build order and listed in notBuilt', () => {
    const p = coverageProblemsOf(input({ ...complete, notBuilt: [...complete.notBuilt!, { slug: 'rifle', reason: 'oops' }] }));
    expect(p).toEqual([expect.stringContaining('"rifle" is named in the build order and also listed in notBuilt')]);
  });
  it('(c) fails when a purchasable science is in no set and not in notBought, and when one is both', () => {
    expect(coverageProblemsOf(input({ ...complete, notBought: [] }))).toEqual([expect.stringContaining('science "Gamma" is purchasable but in none of the sciences sets')]);
    expect(coverageProblemsOf(input({ ...complete, sciences: [['Alpha'], ['Beta', 'Gamma']] }))).toEqual([expect.stringContaining('science "Gamma" is in a sciences set and also listed in notBought')]);
    expect(coverageProblemsOf(input({ ...complete, sciences: [['Alpha'], ['Beta', 'Gamma']], notBought: [] }))).toEqual([]); // several sets: any set counts
  });
  it('rejects a reason-less, unknown, unbuildable or duplicate exemption', () => {
    const p = coverageProblemsOf(input({ ...complete, notBuilt: [{ slug: 'tank', reason: '' }, { slug: 'wall', reason: 'x' }, { slug: 'ghost', reason: 'x' }, { slug: 'jet', reason: 'x' }, { slug: 'wall', reason: 'x' }] }));
    expect(p).toEqual([
      expect.stringContaining('notBuilt "tank" has no reason'), expect.stringContaining('notBuilt names "ghost", which is not an entry'),
      expect.stringContaining('notBuilt names "jet", which is not buildable'), expect.stringContaining('notBuilt lists "wall" twice'),
    ]);
  });
});

describe('the upgrade coverage, on a fixture', () => {
  const complete = order({
    upgrades: [{ name: 'Base Stealth', structure: 'hub', object: true, creditsAtLeast: 1500 }, { name: 'Tow Winch', structure: 'barracks', creditsAtLeast: 1500 }],
    kits: { defaults: [{ unit: 'rifle', kits: ['Gap Kit'] }] }, notBoughtUpgrades: [{ upgrade: 'Hacker Uplink', reason: 'no hackers' }, { upgrade: 'Cloak', reason: 'later' }],
  });
  const withUp = (over: Partial<BuildOrder>): CoverageInput => input({ ...complete, notBuilt: [{ slug: 'tank', reason: 'x' }, { slug: 'wall', reason: 'x' }], notBought: [{ science: 'Gamma', reason: 'x' }], ...over });

  it('passes when every buyable upgrade is bought by the upgrades list or the kits, or listed', () => {
    expect(coverageProblemsOf(withUp({}))).toEqual([]);
    expect([...upgradesBoughtBy(complete)].sort()).toEqual(['Base Stealth', 'Gap Kit', 'Tow Winch']);
    // a kit answer counts as bought too
    expect([...upgradesBoughtBy(order({ kits: { defaults: [], answers: [{ kit: 'Flak', enemyAir: true }] } }))]).toEqual(['Flak']);
  });
  it('(d) fails, naming the upgrade, when a buyable upgrade is bought by nothing and not listed', () => {
    expect(coverageProblemsOf(withUp({ notBoughtUpgrades: [{ upgrade: 'Cloak', reason: 'later' }] }))).toEqual([expect.stringContaining('upgrade "Hacker Uplink" can be bought but the build order buys it nowhere')]);
    expect(coverageProblemsOf(withUp({ upgrades: [{ name: 'Base Stealth', structure: 'hub', object: true, creditsAtLeast: 1500 }] }))).toEqual([expect.stringContaining('upgrade "Tow Winch" can be bought')]);
    expect(coverageProblemsOf(withUp({ kits: undefined }))).toEqual([expect.stringContaining('upgrade "Gap Kit" can be bought')]);
  });
  it('(e) fails when an upgrade is both bought and listed', () => {
    const p = coverageProblemsOf(withUp({ notBoughtUpgrades: [...complete.notBoughtUpgrades!, { upgrade: 'Tow Winch', reason: 'oops' }] }));
    expect(p).toEqual([expect.stringContaining('upgrade "Tow Winch" is bought by the build order and also listed in notBoughtUpgrades')]);
  });
  it('(f) rejects a reason-less, unknown, hidden, mode or duplicate exemption', () => {
    const p = coverageProblemsOf(withUp({ notBoughtUpgrades: [{ upgrade: 'Hacker Uplink', reason: ' ' }, { upgrade: 'Cloak', reason: 'x' }, { upgrade: 'Ghost', reason: 'x' }, { upgrade: 'Old Idea', reason: 'x' }, { upgrade: 'Mode Defensive', reason: 'x' }, { upgrade: 'Cloak', reason: 'x' }] }));
    expect(p).toEqual([
      expect.stringContaining('notBoughtUpgrades "Hacker Uplink" has no reason'), expect.stringContaining('notBoughtUpgrades names "Ghost", which is not an upgrade a player'),
      expect.stringContaining('notBoughtUpgrades names "Old Idea"'), expect.stringContaining('notBoughtUpgrades names "Mode Defensive"'), expect.stringContaining('notBoughtUpgrades lists "Cloak" twice'),
    ]);
  });
  it('catches an upgrade a branch adds to the faction document and the ruleset (Swarm Expansion) by itself', () => {
    const grown = { ...withUp({}), docUpgrades: [...withUp({}).docUpgrades, 'Swarm Expansion'], upgrades: [...withUp({}).upgrades, { id: 'u2050.Upgrade_SwarmExpansion', type: 'player' }] };
    expect(coverageProblemsOf(grown)).toEqual([expect.stringContaining('upgrade "Swarm Expansion" can be bought')]);
  });
  it('buys nothing for a hidden upgrade, a mode, or a name the ruleset does not define', () => {
    expect(purchasableUpgradesOf(['A', 'B', 'C', 'Mode Defensive'], ['B', 'Mode Defensive'], [{ id: 'u2050.Upgrade_A', type: 'player' }, { id: 'u2050.Upgrade_B', type: 'player' }, { id: 'u2050.Upgrade_ModeDefensive', type: 'player' }])).toEqual(['A']);
    expect(purchasableUpgradesOf(['Kit'], [], [{ id: 'u2050.Upgrade_Kit', type: 'object' }])).toEqual(['Kit']);
  });
});

describe('the committed build orders', () => {
  it('cover every buildable object and purchasable science of their faction document', () => {
    const { all } = toolchain();
    expect(all.problems.filter((p) => / build order: /.test(p))).toEqual([]);
  });
});
