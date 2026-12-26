// 2050 generals, slice L3 (docs/plans/2050-generals-build.md section 4): the committed Argent card sets. Each of Standard and the three generals holds three cards at each of ranks 2 to 5;
// each card excludes its two rivals and grants something that exists; a player buys only from their own ladder, and one card of a set shuts the other two.
import { describe, expect, it } from 'vitest';
import { activePurchaseSets, canPurchaseScience } from '../../src/player/science';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const LADDERS = ['Standard', 'Skyward', 'Hardlight', 'Netrunner'] as const;
type Ladder = (typeof LADDERS)[number];
const GENERAL: Record<Ladder, string | null> = { Standard: null, Skyward: 'u2050.Upgrade_GeneralSkyward', Hardlight: 'u2050.Upgrade_GeneralHardlight', Netrunner: 'u2050.Upgrade_GeneralNetrunner' };

function play(ladder: Ladder, skill = 4000): U2050World {
  const w = u2050World(1);
  const general = GENERAL[ladder];
  if (general !== null) w.world.services.economy.addPlayerUpgrade(ARGENT, general);
  if (skill > 0) w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: skill });
  w.run(5);
  return w;
}

/** The sciences the player's active ladder offers, by the rank the card needs. */
function offered(w: U2050World): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const set of activePurchaseSets(w.world, ARGENT)) {
    for (const { command } of w.world.content.commandSets.get(set.commandSet)!.slots) {
      const def = w.world.content.commands.get(command)!;
      if (def.action !== 'purchaseScience') continue;
      const science = w.world.content.sciences.get(def.sciences[0]!)!;
      const rank = Number(science.prerequisites.map((p) => /Science_Rank(\d)$/.exec(p)?.[1]).find((r) => r !== undefined));
      out.set(rank, [...(out.get(rank) ?? []), science.id]);
    }
  }
  return out;
}
const status = (w: U2050World, science: string) => canPurchaseScience(w.world, ARGENT, science);
const buy = (w: U2050World, science: string): void => {
  w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science });
  w.run(2);
  expect(w.world.players[ARGENT]!.sciences.has(science), science).toBe(true);
};

describe('the Argent card sets', () => {
  for (const ladder of LADDERS) {
    describe(`${ladder}`, () => {
      const w = play(ladder);
      const sets = offered(w);
      it('holds three cards at each of ranks 2 to 5 and no other rank', () => {
        expect([...sets.keys()].sort()).toEqual([2, 3, 4, 5]);
        for (const rank of [2, 3, 4, 5]) expect(sets.get(rank), `rank ${rank}`).toHaveLength(3);
        for (const rank of [2, 3, 4, 5]) expect(new Set(sets.get(rank)).size).toBe(3);
      });
      it('names its cards for this ladder, one point each, and every card excludes exactly the other two of its set', () => {
        for (const [rank, cards] of sets) {
          for (const id of cards) {
            const def = w.world.content.sciences.get(id)!;
            expect(id.startsWith(`u2050.Science_Card_${ladder}_R${rank}_`), id).toBe(true);
            expect(def.purchaseCost, id).toBe(1);
            expect([...def.excludes].sort(), id).toEqual(cards.filter((c) => c !== id).sort());
          }
        }
      });
      it('every card grants a power, a unit or a trait that exists', () => {
        for (const cards of sets.values()) {
          for (const id of cards) {
            const def = w.world.content.sciences.get(id)!;
            const sciences = def.grantsSciences ?? [];
            const upgrades = def.grantsUpgrades ?? [];
            expect(sciences.length + upgrades.length, id).toBeGreaterThan(0);
            for (const s of sciences) expect(w.world.content.sciences.has(s), `${id} grants ${s}`).toBe(true);
            for (const u of upgrades) expect(w.world.content.upgrades.has(u), `${id} grants ${u}`).toBe(true);
          }
        }
      });
      it('a card is refused before its rank, and bought once the rank is there', () => {
        const fresh = play(ladder, 0);
        const rankTwo = offered(fresh).get(2)![0]!;
        expect(status(fresh, rankTwo)).toBe('prerequisites');
        expect(status(w, rankTwo)).toBeNull();
      });
      it('buying one card of a set refuses the other two, and the next rank is still open', () => {
        const p = play(ladder);
        const [first, second, third] = offered(p).get(2)!;
        buy(p, first!);
        expect(status(p, second!)).toBe('excluded');
        expect(status(p, third!)).toBe('excluded');
        expect(status(p, first!)).toBe('alreadyOwned');
        expect(status(p, offered(p).get(3)![0]!)).toBeNull();
      });
      it('a card grants what it says when bought: the power, the unit or the trait', () => {
        for (const rank of [2, 3, 4, 5]) {
          for (const id of offered(w).get(rank)!) {
            const p = play(ladder);
            const def = p.world.content.sciences.get(id)!;
            // take the earlier ranks' first cards so this rank is reachable
            for (let r = 2; r < rank; r++) buy(p, offered(p).get(r)![0]!);
            buy(p, id);
            for (const s of def.grantsSciences ?? []) expect(p.world.players[ARGENT]!.sciences.has(s), `${id} grants ${s}`).toBe(true);
            for (const u of def.grantsUpgrades ?? []) expect(p.world.players[ARGENT]!.upgrades.has(u), `${id} grants ${u}`).toBe(true);
          }
        }
      });
      it('never offers a card of another ladder', () => {
        for (const other of LADDERS.filter((l) => l !== ladder)) {
          const theirs = offered(play(other));
          for (const cards of theirs.values()) {
            for (const id of cards) expect(status(w, id), `${ladder} player, ${id}`).toBe('notBuildable');
          }
        }
      });
    });
  }
  it('a card is not the underlying power: Strike Corridor is bought only as the Skyward rank 5 card', () => {
    const sky = play('Skyward');
    expect(status(sky, 'u2050.Science_StrikeCorridor')).toBe('notBuildable');
    const std = play('Standard');
    expect(status(std, 'u2050.Science_Card_Skyward_R5_StrikeCorridor')).toBe('notBuildable');
  });
});
