// 2050 generals, slice S1 (docs/plans/2050-generals-build.md sections 2, 3 and 9): the two sim seams a general is built on, proved on the committed 2050 rules with hand-built content.
//   1. `{ withoutUpgrade }` prerequisite: an object is refused for the player who owns that upgrade and allowed for everyone else (how a general removes a unit).
//   2. `FactionDef.generals`: the player who owns a general's upgrade sees and may buy only that general's purchase sets; anyone else the faction's own; ranks 1 to 5 are valid set ranks.
// Zero Hour never writes either field, so its behaviour is unchanged; the Zero Hour proof is the unchanged scenario hashes and the existing suites.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { canBuild, canMakeUnit, missingPrerequisites, prerequisitesMet } from '../../src/commands/availability';
import { canPurchaseScience } from '../../src/player/science';
import { productionOf } from '../../src/production/runtime';
import { playerPanel } from '../../src/ui/panel';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const SKY = 'u2050.Upgrade_GeneralSky';
const WALL = 'u2050.Upgrade_GeneralWall';
const S = (n: string): string => `u2050.Science_${n}`;
/** Two cards of the Standard ladder (the faction's own sets), by their wrapper sciences. */
const STD_RELAY = 'u2050.Science_Card_Standard_R2_RelayDrop';
const STD_HARDLINE = 'u2050.Science_Card_Standard_R3_Hardline';
type Entry = Record<string, unknown> & { id: string };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

/** A purchase card: its science (needs the rank), the buy command and a one-slot set holding it. Returns the set. */
function card(files: RulesFiles, name: string, rank: number): string {
  entries(files, 'sciences').push({ id: S(name), label: name, prerequisites: [S('Argent'), S(`Rank${rank}`)], purchaseCost: 1, grantable: true, unmapped: [], excludes: [] });
  entries(files, 'commands').push({ id: `u2050.Cmd_Promote${name}`, action: 'purchaseScience', object: null, upgrade: null, specialPower: null, sciences: [S(name)], weaponSlot: null, options: [], unmapped: [] });
  entries(files, 'commandSets').push({ id: `u2050.Set_Test${name}`, slots: [{ slot: 1, command: `u2050.Cmd_Promote${name}` }], unmapped: [] });
  return `u2050.Set_Test${name}`;
}

/** Two generals on Argent (Sky: the faction's level 1 set at rank 2 and its own set at rank 4; Wall: its own sets at ranks 2 and 5) and five ranks, a point each. */
function withGenerals(files: RulesFiles): void {
  const game = entries(files, 'gameData')[0]! as unknown as { ranks: { level: number; skillPointsNeeded: number; sciencesGranted: string[]; sciencePurchasePointsGranted: number }[] };
  for (const [level, at] of [[4, 1500], [5, 2100]] as const) {
    if (game.ranks.some((r) => r.level === level)) continue; // the committed rules have five ranks since the ladder slice (L1); this adds them only to rules that lack them
    entries(files, 'sciences').push({ id: S(`Rank${level}`), label: `Rank ${level}`, prerequisites: [], purchaseCost: 0, grantable: false, unmapped: [] });
    game.ranks.push({ level, skillPointsNeeded: at, sciencesGranted: [S(`Rank${level}`)], sciencePurchasePointsGranted: 1 });
  }
  for (const id of [SKY, WALL]) entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, unmapped: [] });
  const skyFour = card(files, 'SkyFour', 4);
  const wallTwo = card(files, 'WallTwo', 2);
  const wallFive = card(files, 'WallFive', 5);
  const argent = entries(files, 'factions').find((f) => f.id === 'u2050.FactionArgent')!;
  argent['generals'] = [
    { id: 'sky', label: 'Sky', upgrade: SKY, purchaseScienceSets: [{ rank: 2, commandSet: 'u2050.Set_PromoteArgentLevel1' }, { rank: 4, commandSet: skyFour }] },
    { id: 'wall', label: 'Wall', upgrade: WALL, purchaseScienceSets: [{ rank: 2, commandSet: wallTwo }, { rank: 5, commandSet: wallFive }] },
  ];
}

/** An Argent player (player 1) of the given general, ranked up by `skill` points (a point to spend per rank gained). */
function argentWorld(general: string | null, skill: number, edit: (files: RulesFiles) => void = withGenerals): U2050World {
  const w = u2050World(1, edit);
  if (general !== null) w.world.services.economy.addPlayerUpgrade(ARGENT, general);
  w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: skill });
  w.run(5);
  return w;
}
const buy = (w: U2050World, science: string): void => { w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science }); w.run(2); };
const ranksOf = (w: U2050World, player = ARGENT): number[] => playerPanel(w.world, player).purchase.map((s) => s.rank);
const button = (w: U2050World, rank: number) => playerPanel(w.world, ARGENT).purchase.find((s) => s.rank === rank)!.buttons[0]!;
const content = (w: U2050World) => w.world.content;

describe('the active ladder of a faction with generals', () => {
  it('the content compiles: the generals and their ranks 4 and 5 are in the faction, and the rank reaches 5', () => {
    const w = argentWorld(null, 4000);
    const f = content(w).factions.get('u2050.FactionArgent')!;
    expect(f.generals?.map((g) => [g.id, g.upgrade, g.purchaseScienceSets.map((s) => s.rank)])).toEqual([['sky', SKY, [2, 4]], ['wall', WALL, [2, 5]]]);
    expect(w.world.players[ARGENT]!.rankLevel).toBe(5);
    expect(w.world.players[ARGENT]!.sciencePurchasePoints).toBe(4);
  });

  it('a player with no general (Standard) sees and may buy the faction\'s own sets, and none of a general\'s cards', () => {
    const w = argentWorld(null, 4000);
    expect(ranksOf(w)).toEqual([2, 3, 4, 5]);
    expect(canPurchaseScience(w.world, ARGENT, STD_RELAY)).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, STD_HARDLINE)).toBeNull();
    for (const c of ['SkyFour', 'WallTwo', 'WallFive']) expect(canPurchaseScience(w.world, ARGENT, S(c)), c).toBe('notBuildable');
    buy(w, S('WallFive'));
    expect(w.world.players[ARGENT]!.sciences.has(S('WallFive'))).toBe(false);
    expect(w.world.players[ARGENT]!.sciencePurchasePoints, 'the refused card spent nothing').toBe(4);
  });

  it('the Sky player sees its own ladder (ranks 2 and 4) and buys the rank 4 card; the faction\'s level 2 card is closed to it', () => {
    const w = argentWorld(SKY, 400); // rank 3 (350), two points
    expect(w.world.players[ARGENT]!.rankLevel).toBe(3);
    expect(ranksOf(w)).toEqual([2, 4]);
    expect(canPurchaseScience(w.world, ARGENT, STD_HARDLINE), 'a Standard card, on no Sky set').toBe('notBuildable');
    expect(canPurchaseScience(w.world, ARGENT, S('WallTwo'))).toBe('notBuildable');
    expect(canPurchaseScience(w.world, ARGENT, STD_RELAY), 'a card both ladders share').toBeNull();
    // the rank 4 set is on the panel but shut until rank 4
    expect(button(w, 4)).toMatchObject({ state: 'hidden', reason: 'prerequisites' });
    expect(canPurchaseScience(w.world, ARGENT, S('SkyFour'))).toBe('prerequisites');
    w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 400 });
    w.run(5);
    expect(w.world.players[ARGENT]!.rankLevel).toBe(4);
    expect(button(w, 4)).toMatchObject({ state: 'active' });
    const before = w.world.players[ARGENT]!.sciencePurchasePoints;
    buy(w, S('SkyFour'));
    expect(w.world.players[ARGENT]!.sciences.has(S('SkyFour'))).toBe(true);
    expect(w.world.players[ARGENT]!.sciencePurchasePoints).toBe(before - 1);
    expect(button(w, 4)).toMatchObject({ state: 'restricted', reason: 'alreadyOwned' });
  });

  it('the Wall player\'s ladder is its own (ranks 2 and 5), and rank 5 opens its last set', () => {
    const w = argentWorld(WALL, 4000);
    expect(ranksOf(w)).toEqual([2, 5]);
    expect(canPurchaseScience(w.world, ARGENT, S('WallTwo'))).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, S('WallFive'))).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, STD_RELAY), 'the Sky ladder\'s card').toBe('notBuildable');
    expect(canPurchaseScience(w.world, ARGENT, S('SkyFour'))).toBe('notBuildable');
    buy(w, S('WallFive'));
    expect(w.world.players[ARGENT]!.sciences.has(S('WallFive'))).toBe(true);
  });

  it('a faction without generals is untouched: Kiln (its generals taken out of the data; K12 gave it three) keeps its own sets and buys its own cards whatever Argent does', () => {
    const noKilnGenerals = (files: RulesFiles): void => { withGenerals(files); delete entries(files, 'factions').find((f) => f.id === 'u2050.FactionKiln')!['generals']; };
    const w = argentWorld(SKY, 4000, noKilnGenerals);
    const kiln = content(w).factions.get('u2050.FactionKiln')!;
    expect(kiln.generals).toBeUndefined();
    expect(ranksOf(w, KILN)).toEqual(kiln.purchaseScienceSets.map((s) => s.rank));
    expect(ranksOf(w, KILN).length).toBeGreaterThan(0);
    w.world.enqueue({ type: 'debug.addSkillPoints', player: KILN, to: KILN, amount: 4000 });
    w.run(5);
    expect(canPurchaseScience(w.world, KILN, S('Card_Standard_R2_CoolantBurst'))).toBeNull();
    expect(canPurchaseScience(w.world, KILN, S('SkyFour'))).toBe('prerequisites'); // refused on the science it needs, as for any faction without generals
  });

  it('without the generals in the faction data nothing changes: the Sky upgrade alone leaves the faction\'s ladder', () => {
    const strip = (files: RulesFiles): void => { withGenerals(files); delete entries(files, 'factions').find((f) => f.id === 'u2050.FactionArgent')!['generals']; };
    const w = argentWorld(SKY, 4000, strip);
    expect(ranksOf(w)).toEqual([2, 3, 4, 5]);
    expect(canPurchaseScience(w.world, ARGENT, STD_HARDLINE)).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, S('WallFive')), 'with no generals the sets are not checked: only the rank stops it, and it is reached').toBeNull();
  });

  it('a player who owns two general upgrades follows the first general of the faction\'s list (Sky), and the other ladder stays closed', () => {
    const w = argentWorld(SKY, 4000);
    w.world.services.economy.addPlayerUpgrade(ARGENT, WALL);
    w.run(1);
    expect(ranksOf(w)).toEqual([2, 4]);
    expect(canPurchaseScience(w.world, ARGENT, S('WallTwo'))).toBe('notBuildable');
    expect(canPurchaseScience(w.world, ARGENT, S('WallFive'))).toBe('notBuildable');
    expect(canPurchaseScience(w.world, ARGENT, S('SkyFour')), 'rank 5 here, so the Sky rank 4 card is open').toBeNull();
  });

  it('a faction with an empty generals array is a faction without generals: its own sets, and no general ladder check', () => {
    const empty = (files: RulesFiles): void => { withGenerals(files); entries(files, 'factions').find((f) => f.id === 'u2050.FactionArgent')!['generals'] = []; };
    const w = argentWorld(SKY, 4000, empty);
    expect(content(w).factions.get('u2050.FactionArgent')!.generals).toBeUndefined();
    expect(ranksOf(w)).toEqual([2, 3, 4, 5]);
    expect(canPurchaseScience(w.world, ARGENT, STD_HARDLINE)).toBeNull();
    expect(canPurchaseScience(w.world, ARGENT, S('WallFive'))).toBeNull();
  });
});

describe('the withoutUpgrade prerequisite', () => {
  /** Mason (the Command Hub's worker) is removed for the owner of `SKY`. */
  const removeMason = (files: RulesFiles): void => {
    withGenerals(files);
    const mason = entries(files, 'objects').find((o) => o.id === 'u2050.Mason')!;
    (mason['prerequisites'] as unknown[]).push({ withoutUpgrade: SKY });
  };
  /** Players 1 and 2 are both Argent with a Command Hub each; player 1 takes the general upgrade. */
  function twoArgents(): { w: U2050World; hub1: SimObject; hub2: SimObject } {
    const setups: PlayerSetup[] = [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionArgent', color: 2, money: 100000 },
    ];
    const w = u2050World(1, removeMason, 300, undefined, setups);
    return { w, hub1: w.make('u2050.CommandHub', 1, 100, 100), hub2: w.make('u2050.CommandHub', 2, 200, 200) };
  }

  it('is met until the player owns the upgrade, and then refused with the plain prerequisites reason (not needsUpgrade)', () => {
    const { w, hub1 } = twoArgents();
    const mason = w.world.content.template('u2050.Mason')!;
    expect(mason.prerequisites).toEqual([{ withoutUpgrade: SKY }]);
    expect(prerequisitesMet(w.world, 1, mason)).toBe(true);
    expect(missingPrerequisites(w.world, 1, mason)).toEqual([]);
    expect(canBuild(w.world, 1, mason)).toBeNull();
    expect(canMakeUnit(w.world, hub1, mason)).toBeNull();
    w.world.services.economy.addPlayerUpgrade(1, SKY);
    expect(prerequisitesMet(w.world, 1, mason)).toBe(false);
    expect(missingPrerequisites(w.world, 1, mason)).toEqual([{ kind: 'withoutUpgrade', id: SKY }]);
    expect(canBuild(w.world, 1, mason)).toBe('prerequisites');
    expect(canMakeUnit(w.world, hub1, mason)).toBe('prerequisites');
  });

  it('is the owner\'s alone: the other Argent player, without the upgrade, still builds the object', () => {
    const { w, hub2 } = twoArgents();
    w.world.services.economy.addPlayerUpgrade(1, SKY);
    const mason = w.world.content.template('u2050.Mason')!;
    expect(canBuild(w.world, 2, mason)).toBeNull();
    expect(canMakeUnit(w.world, hub2, mason)).toBeNull();
    expect(missingPrerequisites(w.world, 2, mason)).toEqual([]);
  });

  it('a direct train command is refused for the owner of the upgrade and queues for the other player', () => {
    const { w, hub1, hub2 } = twoArgents();
    w.world.services.economy.addPlayerUpgrade(1, SKY);
    w.world.enqueue({ type: 'train', player: 1, objects: [hub1.id], template: 'u2050.Mason' });
    w.world.enqueue({ type: 'train', player: 2, objects: [hub2.id], template: 'u2050.Mason' });
    const events = w.run(2);
    const rejected = events.flatMap((e) => (e.type === 'commandRejected' ? [[e.player, e.reason]] : []));
    expect(rejected).toEqual([[1, 'prerequisites']]);
    expect(productionOf(hub1)?.entries().length).toBe(0);
    expect(productionOf(hub2)?.entries().length).toBe(1);
  });
});
