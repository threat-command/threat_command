// `PlayerSetup.assist` (docs/plans/EASIER_DIFFICULTY_2026-11-08.md): a game's per-player handicap. Every hook is skipped while the player has none, so the
// "without assist" cases pin the stock values and the "with assist" cases pin the handicapped ones. Expected values are typed by hand.
import { describe, expect, it } from 'vitest';
import { TEMPLATE_ECONOMY_DEFAULTS } from '../../src';
import type { MoneyReason, PlayerAssist, SimEvent, TemplateDef } from '../../src';
import { makeWorld } from '../fixtures/core';
import { shrunkLine } from '../../src/aiplayer/teams';
import { weaponsOf } from '../../src/combat';
import { makeDamageInfo } from '../../src/combat/damage';
import { skirmishWorld } from '../fixtures/skirmishDWorld';
import { CRUSADER_GEOMETRY, combatData, dummy, makeCombatWorld, unit, weaponDef } from '../fixtures/combat';

const NONE: PlayerAssist = { income: 1, buildTime: 1, armor: 1, damage: 1, range: 1, sight: 1 };
const EASIEST: PlayerAssist = { income: 3, buildTime: 2, armor: 4, damage: 2, range: 2, sight: 2 };
const EASY: PlayerAssist = { income: 2, buildTime: 1.5, armor: 2, damage: 1.5, range: 1, sight: 1 };
const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);

const players = (assist?: PlayerAssist) => [{ index: 1, faction: 'a', color: 1, money: 1000, ...(assist === undefined ? {} : { assist }) }];
const tpl = (sec: number): TemplateDef => ({ ...TEMPLATE_ECONOMY_DEFAULTS, id: 'u', index: 0, kinds: ['vehicle'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, layer: 'ground', components: [], cost: { money: 600, buildTimeSec: sec, refund: 0 } });

describe('assist: income', () => {
  const paid = (assist: PlayerAssist | undefined, reason: MoneyReason): number => {
    const w = makeWorld({ players: players(assist) });
    w.services.economy.deposit(1, 100, reason);
    return ofType(w.step().events, 'moneyChanged')[0]!.delta;
  };
  it('multiplies earned money by the integer factor and reports the multiplied delta', () => {
    expect(paid(undefined, 'supply')).toBe(100);
    expect(paid(EASY, 'supply')).toBe(200);
    expect(paid(EASIEST, 'supply')).toBe(300);
    for (const reason of ['hack', 'bounty', 'crate'] as const) expect(paid(EASIEST, reason)).toBe(300);
  });
  it('does not touch money that already existed or script gifts', () => {
    for (const reason of ['refund', 'sell', 'steal', 'ai', 'debug'] as const) expect(paid(EASIEST, reason)).toBe(100);
  });
  it('a factor of 1 changes nothing', () => {
    expect(paid(NONE, 'supply')).toBe(100);
  });
});

describe('assist: build and research time', () => {
  // a plant and no consumer is full power; with nothing the fixture reads 0 / 0 as half speed (decision S1)
  const unitFrames = (a?: PlayerAssist): number => {
    const w = makeWorld({ players: players(a), templates: [{ id: 'plant', components: [], energy: { production: 5, bonus: 0 } }] });
    w.create('plant', 1, { x: 0, y: 0, z: 0 }, 0);
    return w.services.economy.calcTimeToBuild(1, tpl(20));
  };
  it('a 20 s unit at full power takes 600 / 400 / 300 frames at none / Easy / Easiest', () => {
    expect([unitFrames(undefined), unitFrames(EASY), unitFrames(EASIEST)]).toEqual([600, 400, 300]);
  });
  it('research is sped up the same way and never below one frame', () => {
    const w = makeWorld({ players: players(EASIEST) });
    expect(w.services.economy.calcTimeToBuild(1, { cost: { money: 0, buildTimeSec: 30, refund: 0 } } as never)).toBe(450);
    expect(w.services.economy.calcTimeToBuild(1, { cost: { money: 0, buildTimeSec: 0, refund: 0 } } as never)).toBe(1);
  });
});

describe('assist: damage and armor between enemies', () => {
  /** An armorPiercing (or `type`) hit of 100 from a player-1 object on a player-2 victim, or on a player-1 friend; returns the health lost. */
  const hit = (a1: PlayerAssist | undefined, a2: PlayerAssist | undefined, onFriend = false, type = 'armorPiercing'): number => {
    const w = makeCombatWorld({ templates: [dummy('fx.A', 1000), dummy('fx.B', 1000)], data: combatData([]) });
    if (a1 !== undefined) w.world.players[1]!.assist = a1;
    if (a2 !== undefined) w.world.players[2]!.assist = a2;
    const src = w.spawn('fx.A', 1, 200, 100);
    const target = onFriend ? w.spawn('fx.A', 1, 150, 100) : w.spawn('fx.B', 2, 100, 100);
    const before = target.slots.body!.health;
    target.slots.body!.attemptDamage(makeDamageInfo({ source: src.id, sourcePlayer: src.owner, damageType: type, amount: 100 }));
    return before - target.slots.body!.health;
  };
  it('without assist an enemy hit of 100 lands as 100', () => {
    expect(hit(undefined, undefined)).toBe(100);
  });
  it('the attacker\'s damage multiplies: Easiest 200, Easy 150', () => {
    expect(hit(EASIEST, undefined)).toBe(200);
    expect(hit(EASY, undefined)).toBe(150);
  });
  it('the victim owner\'s armor divides: Easy takes 50, Easiest 25', () => {
    expect(hit(undefined, EASY)).toBe(50);
    expect(hit(undefined, EASIEST)).toBe(25);
  });
  it('friendly fire and unresistable damage are not scaled', () => {
    expect(hit(EASIEST, undefined, true)).toBe(100);
    expect(hit(EASIEST, undefined, false, 'unresistable')).toBe(100);
  });
});

describe('assist: fight factors aimed at single opponents (versus)', () => {
  const THREE = [
    { index: 1, faction: 'fx.A', color: 1, relations: [{ with: 2, relation: 'enemies' as const }, { with: 3, relation: 'enemies' as const }] },
    { index: 2, faction: 'fx.B', color: 2, relations: [{ with: 3, relation: 'enemies' as const }] },
    { index: 3, faction: 'fx.B', color: 3 },
  ];
  /** A hit of 100 from a `from` player's object on a `to` player's object in a three-player world where player 1 has `assist` and the others none (or `other` for the hitter/victim that is not player 1). */
  const hit = (assist: PlayerAssist | undefined, from: number, to: number, other?: PlayerAssist): number => {
    const w = makeCombatWorld({ templates: [dummy('fx.A', 1000), dummy('fx.B', 1000)], data: combatData([]), players: THREE });
    if (assist !== undefined) w.world.players[1]!.assist = assist;
    if (other !== undefined) w.world.players[from === 1 ? to : from]!.assist = other;
    const src = w.spawn('fx.A', from, 200, 100);
    const target = w.spawn('fx.B', to, 100, 100);
    const before = target.slots.body!.health;
    target.slots.body!.attemptDamage(makeDamageInfo({ source: src.id, sourcePlayer: src.owner, damageType: 'armorPiercing', amount: 100 }));
    return before - target.slots.body!.health;
  };
  const VERSUS_2: PlayerAssist = { ...NONE, versus: [{ player: 2, armor: 2, damage: 1.5 }] };
  it('the person\'s damage and armour rows apply against that player alone, in both directions', () => {
    expect(hit(VERSUS_2, 1, 2)).toBe(150);
    expect(hit(VERSUS_2, 2, 1)).toBe(50);
    expect(hit(VERSUS_2, 1, 3)).toBe(100);
    expect(hit(VERSUS_2, 3, 1)).toBe(100);
  });
  it('the top-level armor and damage are not used for fights once there is a table', () => {
    const odd: PlayerAssist = { ...EASIEST, versus: [{ player: 2, armor: 2, damage: 1.5 }] };
    expect(hit(odd, 1, 3)).toBe(100);
    expect(hit(odd, 3, 1)).toBe(100);
    expect(hit(odd, 1, 2)).toBe(150);
  });
  it('an empty table means no fight help against anyone', () => {
    expect([hit({ ...EASIEST, versus: [] }, 1, 2), hit({ ...EASIEST, versus: [] }, 2, 1)]).toEqual([100, 100]);
  });
  it('rows combine with the other side\'s own handicap, and a player without a table still uses its match-wide factors', () => {
    expect(hit(VERSUS_2, 1, 2, EASY)).toBe(75); // 100 x 1.5 / 2 (player 2's armour)
    expect(hit(VERSUS_2, 2, 1, EASY)).toBe(75); // 100 x 1.5 (player 2's damage) / 2 (player 1's row)
    expect(hit(undefined, 2, 1, EASY)).toBe(150);
  });
  it('without a table the world is bit-identical: the same hash and the same hits as a match-wide assist', () => {
    const hashOf = (a: PlayerAssist): string => String(makeWorld({ players: players(a) }).hash());
    expect(hashOf(EASY)).toBe(hashOf({ ...EASY }));
    expect(hashOf({ ...EASY, versus: [{ player: 2, armor: 2, damage: 1.5 }] })).not.toBe(hashOf(EASY));
    expect(hashOf({ ...EASY, versus: [{ player: 2, armor: 2, damage: 1.5 }] })).not.toBe(hashOf({ ...EASY, versus: [{ player: 3, armor: 2, damage: 1.5 }] }));
    expect(hashOf({ ...EASY, versus: [{ player: 2, armor: 2, damage: 1.5 }] })).not.toBe(hashOf({ ...EASY, versus: [{ player: 2, armor: 2, damage: 2 }] }));
    expect(hashOf({ ...EASY, versus: [] })).not.toBe(hashOf(EASY));
  });
  it('a checkpoint carries the rows: a world made without them and restored from it has them and hashes alike', () => {
    const rows = [{ player: 2, armor: 2, damage: 1.5 }, { player: 3, armor: 4, damage: 2 }];
    const a = makeWorld({ players: players({ ...NONE, versus: rows }) });
    a.step();
    const b = makeWorld({ players: players(NONE) });
    expect(b.hash()).not.toBe(a.hash());
    b.restore(JSON.parse(JSON.stringify(a.checkpoint())));
    expect(b.players[1]!.assist!.versus).toEqual(rows);
    expect(b.hash()).toBe(a.hash());
  });
  it('the world keeps its own copy of the rows', () => {
    const rows = [{ player: 2, armor: 2, damage: 1.5 }];
    const w = makeWorld({ players: players({ ...NONE, versus: rows }) });
    rows[0]!.armor = 9;
    expect(w.players[1]!.assist!.versus).toEqual([{ player: 2, armor: 2, damage: 1.5 }]);
  });
});

describe('assist: range', () => {
  const rangeOf = (assist?: PlayerAssist): number => {
    const w = makeCombatWorld({ templates: [unit({ id: 'fx.G', hp: 100, weapon: 'fx.Gun', geometry: CRUSADER_GEOMETRY })], data: combatData([weaponDef({ id: 'fx.Gun', primaryDamage: 10, range: 100 })]) });
    if (assist !== undefined) w.world.players[1]!.assist = assist;
    return weaponsOf(w.spawn('fx.G', 1, 100, 100))!.rangeOf('primary');
  };
  it('doubles for Easiest, is unchanged for Easy and for none', () => {
    const stock = rangeOf();
    expect(stock).toBeGreaterThan(0);
    expect(rangeOf(NONE)).toBe(stock);
    expect(rangeOf(EASY)).toBe(stock);
    expect(rangeOf(EASIEST)).toBeGreaterThan(stock * 1.9);
    expect(rangeOf(EASIEST)).toBeLessThan(stock * 2.1);
  });
});

describe('assist: sight', () => {
  /** A fx.Scout (200-unit shroud range: 5 cells) of player 1 at cell (12, 12); how many cells east of it are clear. */
  const cellsEast = (assist?: PlayerAssist): number => {
    const sw = skirmishWorld();
    if (assist !== undefined) sw.world.players[1]!.assist = assist;
    sw.create('fx.Scout', 1, 500, 500);
    sw.step(2);
    let n = 0;
    while (sw.world.vision.cell(1, 12 + n + 1, 12) === 'clear') n++;
    return n;
  };
  it('doubles the cleared radius for sight 2 (5 to 10 cells) and leaves none, factor 1 and Easy at 5', () => {
    expect(cellsEast()).toBe(5);
    expect(cellsEast(NONE)).toBe(5);
    expect(cellsEast(EASY)).toBe(5);
    expect(cellsEast(EASIEST)).toBe(10);
  });
});

describe('assist: world hash', () => {
  const hashOf = (assist?: PlayerAssist): string => String(makeWorld({ players: players(assist) }).hash());
  it('is stable without assist and differs with it, by value', () => {
    expect(hashOf(undefined)).toBe(hashOf(undefined));
    expect(hashOf(EASY)).not.toBe(hashOf(undefined));
    expect(hashOf(EASY)).not.toBe(hashOf(EASIEST));
  });
});

describe('teamSizePct: unit lines', () => {
  it('maps 1,2,3,4,6,8 at 70% to 1,1,2,3,4,6; a zero line stays zero and a line never drops below one', () => {
    expect([1, 2, 3, 4, 6, 8].map((n) => shrunkLine(n, 70))).toEqual([1, 1, 2, 3, 4, 6]);
    expect(shrunkLine(0, 70)).toBe(0);
    expect(shrunkLine(1, 30)).toBe(1);
  });
});
