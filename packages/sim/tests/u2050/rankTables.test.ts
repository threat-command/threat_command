// 2050 rank tables per faction: Argent, Kiln (K12), Fray (F11) and the Null Directive (N8) play the five-rank ladder; the ruleset's own three ranks (0 / 300 / 900, a purchase point at ranks 2 and 3) are what a faction that states none would play, and no shipped faction is one.
// A faction states its own table (`FactionDef.ranks`); one that states none plays `gameData.ranks`. Everything that reads a rank (skill points to rank, the cap, the points granted,
// a player started at a rank) follows the player's faction.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup } from '../../src';
import { rankTableOf } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 'u2050.FactionArgent';
const KILN = 'u2050.FactionKiln';
const FRAY = 'u2050.FactionFray';
const NULL_DIRECTIVE = 'u2050.FactionNullDirective';
const THREE_RANKS: string[] = [];
const FIVE_RANKS = [ARGENT, KILN, FRAY, NULL_DIRECTIVE];

const setups = (rank?: number): PlayerSetup[] => [ARGENT, KILN, FRAY, NULL_DIRECTIVE].map((faction, i): PlayerSetup => ({ index: i + 1, faction, color: i + 1, money: 1000, ...(rank === undefined ? {} : { rank }) }));
const worldOf = (rank?: number): U2050World => u2050World(1, undefined, 300, undefined, setups(rank));
const player = (w: U2050World, faction: string) => w.world.players.find((p) => p.faction === faction)!;
const give = (w: U2050World, faction: string, amount: number): void => {
  w.world.enqueue({ type: 'debug.addSkillPoints', player: player(w, faction).index, to: player(w, faction).index, amount });
  w.run(2);
};
const table = (w: U2050World, faction: string): number[] => rankTableOf(w.world.content, faction).map((r) => r.skillPointsNeeded);
const TABLES: Record<string, number[]> = { [ARGENT]: [0, 80, 260, 580, 1200], [KILN]: [0, 33, 245, 860, 1650], [FRAY]: [0, 80, 500, 1150, 1900], [NULL_DIRECTIVE]: [0, 20, 410, 1150, 1750] };
const levelsReached = (w: U2050World, faction: string): number[] => w.events.flatMap((e) => (e.type === 'rankChanged' && e.player === player(w, faction).index ? [e.level] : []));

describe('rank tables per faction', () => {
  it('Argent, Kiln, Fray and the Null Directive state the five ranks; the ruleset\'s own table is the three that a faction stating none plays', () => {
    const w = worldOf();
    for (const f of FIVE_RANKS) expect(table(w, f), f).toEqual(TABLES[f]);
    for (const f of THREE_RANKS) {
      expect(w.world.content.factions.get(f)!.ranks, f).toBeUndefined();
      expect(table(w, f), f).toEqual([0, 300, 900]);
    }
    expect(w.world.content.gameData.ranks.map((r) => r.sciencePurchasePointsGranted)).toEqual([0, 1, 1]);
  });

  for (const faction of FIVE_RANKS) it(`a ${faction} player reaches rank 5 at its last threshold, with a purchase point at each of ranks 2 to 5, and goes no further`, () => {
    const w = worldOf();
    const t = TABLES[faction]!;
    const steps = [[t[1]! - 1, 1, 0], [1, 2, 1], [t[2]! - t[1]! - 1, 2, 1], [1, 3, 2], [t[3]! - t[2]! - 1, 3, 2], [1, 4, 3], [t[4]! - t[3]! - 1, 4, 3], [1, 5, 4]] as const;
    for (const [points, rank, purchase] of steps) {
      give(w, faction, points);
      expect([player(w, faction).rankLevel, player(w, faction).sciencePurchasePoints], `after ${points} more`).toEqual([rank, purchase]);
    }
    expect(player(w, faction).skillPoints).toBe(t[4]);
    give(w, faction, 5000);
    expect([player(w, faction).rankLevel, player(w, faction).skillPoints, player(w, faction).sciencePurchasePoints]).toEqual([5, t[4], 4]);
    expect(levelsReached(w, faction)).toEqual([2, 3, 4, 5]);
    expect([...player(w, faction).sciences].filter((s) => /Science_Rank\d$/.test(s)).sort()).toEqual([1, 2, 3, 4, 5].map((n) => `u2050.Science_Rank${n}`));
  });

  for (const faction of THREE_RANKS) {
    it(`${faction} reaches rank 3 at 900, earns two purchase points, and never reaches a rank 4`, () => {
      const w = worldOf();
      const p = player(w, faction);
      give(w, faction, 299);
      expect([p.rankLevel, p.sciencePurchasePoints]).toEqual([1, 0]);
      give(w, faction, 1);
      expect([p.rankLevel, p.sciencePurchasePoints]).toEqual([2, 1]);
      give(w, faction, 599);
      expect([p.rankLevel, p.sciencePurchasePoints]).toEqual([2, 1]);
      give(w, faction, 1);
      expect([p.rankLevel, p.skillPoints, p.sciencePurchasePoints]).toEqual([3, 900, 2]);
      give(w, faction, 100000);
      expect([p.rankLevel, p.skillPoints, p.sciencePurchasePoints]).toEqual([3, 900, 2]);
      expect(levelsReached(w, faction)).toEqual([2, 3]);
      expect([...p.sciences].some((s) => /Science_Rank[45]$/.test(s))).toBe(false);
    });
  }

  it('a player started at a rank begins with that rank\'s skill points, purchase points and sciences, clamped to its own table', () => {
    const w = worldOf(5);
    expect([player(w, ARGENT).rankLevel, player(w, ARGENT).skillPoints, player(w, ARGENT).sciencePurchasePoints]).toEqual([5, 1200, 4]);
    expect([player(w, KILN).rankLevel, player(w, KILN).skillPoints, player(w, KILN).sciencePurchasePoints]).toEqual([5, 1650, 4]);
    expect([player(w, FRAY).rankLevel, player(w, FRAY).skillPoints, player(w, FRAY).sciencePurchasePoints]).toEqual([5, 1900, 4]);
    expect([player(w, NULL_DIRECTIVE).rankLevel, player(w, NULL_DIRECTIVE).skillPoints, player(w, NULL_DIRECTIVE).sciencePurchasePoints]).toEqual([5, 1750, 4]);
    for (const f of THREE_RANKS) {
      expect([player(w, f).rankLevel, player(w, f).skillPoints, player(w, f).sciencePurchasePoints], f).toEqual([3, 900, 2]);
      expect([...player(w, f).sciences].some((s) => /Science_Rank[45]$/.test(s)), f).toBe(false);
    }
    const mid = worldOf(3);
    expect([player(mid, ARGENT).rankLevel, player(mid, ARGENT).skillPoints, player(mid, ARGENT).sciencePurchasePoints]).toEqual([3, 260, 2]);
    expect([player(mid, KILN).rankLevel, player(mid, KILN).skillPoints, player(mid, KILN).sciencePurchasePoints]).toEqual([3, 245, 2]);
    expect([player(mid, FRAY).rankLevel, player(mid, FRAY).skillPoints, player(mid, FRAY).sciencePurchasePoints]).toEqual([3, 500, 2]);
    expect([player(mid, NULL_DIRECTIVE).rankLevel, player(mid, NULL_DIRECTIVE).skillPoints, player(mid, NULL_DIRECTIVE).sciencePurchasePoints]).toEqual([3, 410, 2]);
  });
});
