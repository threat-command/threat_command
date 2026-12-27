// 2050 Null Directive, slice N9 (docs/plans/2050-generals-null-build.md section 1.5): the trait cards of the four Null ladders, bought on the committed rules, change the stat they name. The ladder
// and rank of each card are the committed generals.json; the expected numbers are written out here. Same shape as traitCards.test.ts (Argent's), on the Null Directive fixture.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { playerFactor } from '../../src/player/factors';
import { ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';

const GENERAL: Record<string, string | null> = { Standard: null, Swarm: 'u2050.Upgrade_GeneralSwarm', Colossus: 'u2050.Upgrade_GeneralColossus', Grid: 'u2050.Upgrade_GeneralGrid' };
const card = (ladder: string, rank: number, name: string): string => `u2050.Science_Card_${ladder}_R${rank}_${name}`;

/** A Null Directive player of `ladder`'s general with every rank and a point for each. */
function play(ladder: string): NdWorld {
  const w = ndWorld(1, undefined, false);
  const general = GENERAL[ladder];
  if (general !== null && general !== undefined) w.world.services.economy.addPlayerUpgrade(ND, general);
  w.world.enqueue({ type: 'debug.addSkillPoints', player: ND, to: ND, amount: 4000 });
  for (let i = 0; i < 3; i++) w.make('u2050.Reactor', ND, 1500 + 60 * i, 1500); // power for the whole army: a brown-out slows the fire the weapon-bonus cards are read from
  w.make('u2050.Core', ND, 1500, 1400);
  w.run(5);
  return w;
}
function buy(w: NdWorld, science: string): void {
  w.world.enqueue({ type: 'purchaseScience', player: ND, science });
  w.run(2);
  expect(w.world.players[ND]!.sciences.has(science), science).toBe(true);
}
const level = (o: SimObject): string | undefined => o.slots.experience?.level;
const hp = (o: SimObject): number => o.slots.body!.maxHealth;
const bonus = (o: SimObject, field: 'damage' | 'range' | 'rateOfFire'): number => o.slots.weapons!.bonusFor('primary')[field];

describe('Null trait cards: start veterancy is for the units made afterwards', () => {
  const FIRMWARE: [string, number, string][] = [['Standard', 2, 'StalkerFirmware'], ['Swarm', 2, 'SwarmStalkerFirmware'], ['Colossus', 3, 'ColossusStalkerFirmware'], ['Grid', 3, 'GridStalkerFirmware']];
  for (const [ladder, rank, name] of FIRMWARE) {
    it(`${ladder} rank ${rank} ${name}: a Stalker and a Ripper made afterwards are Veteran, a Mite and a Writ are not, and a Stalker already standing keeps its rank`, () => {
      const w = play(ladder);
      const standing = w.make('u2050.Stalker', ND, 100, 100);
      buy(w, card(ladder, rank, name));
      expect(level(standing)).toBe('regular');
      expect(level(w.make('u2050.Stalker', ND, 200, 100))).toBe('veteran');
      expect(level(w.make('u2050.Ripper', ND, 300, 100))).toBe('veteran');
      expect(level(w.make('u2050.Mite', ND, 400, 100))).toBe('regular');
      expect(level(w.make('u2050.Writ', ND, 500, 100))).toBe('regular');
    });
  }
  const COMMAND: [string, number, string][] = [['Standard', 5, 'NullFieldCommand'], ['Swarm', 5, 'SwarmFieldCommand'], ['Grid', 5, 'GridFieldCommand']];
  for (const [ladder, rank, name] of COMMAND) {
    it(`${ladder} rank ${rank} ${name}: every infantry and vehicle made afterwards is Veteran, a structure is not`, () => {
      const w = play(ladder);
      buy(w, card(ladder, rank, name));
      for (const id of ['u2050.Stalker', 'u2050.Mite', 'u2050.Writ', 'u2050.Mandate']) expect(level(w.make(id, ND, 100, 100)), id).toBe('veteran');
      expect(level(w.make('u2050.Reactor', ND, 300, 100))).toBe('regular');
    });
  }
  it('another player\'s unit is not made Veteran by this player\'s card', () => {
    const w = play('Standard');
    buy(w, card('Standard', 5, 'NullFieldCommand'));
    expect(level(w.make('u2050.Sabre', 2, 100, 100))).toBe('regular');
  });
});

// card, ladder, rank, template, health before, added by the card, a template the card does not name
const HEALTH: [string, string, number, string, number, number, string][] = [
  ['HardenedChassis', 'Standard', 3, 'u2050.Stalker', 145, 15, 'u2050.Reactor'],
  ['HardenedFrames', 'Swarm', 3, 'u2050.Stalker', 145, 22, 'u2050.Writ'],
  ['BatchLines', 'Swarm', 4, 'u2050.Batch', 900, 270, 'u2050.Stalker'],
  ['HeavyFrames', 'Colossus', 3, 'u2050.Writ', 345, 45, 'u2050.Stalker'],
  ['HeavyFrames', 'Colossus', 3, 'u2050.Decree', 863, 113, 'u2050.Batch'],
  ['EscortProtocol', 'Colossus', 4, 'u2050.Phalanx', 295, 59, 'u2050.Stalker'],
  ['HeraldPlating', 'Grid', 3, 'u2050.Herald', 150, 38, 'u2050.Stalker'],
];

describe('Null trait cards: a health trait changes units standing and units made later', () => {
  for (const [name, ladder, rank, template, before, added, unnamed] of HEALTH) {
    it(`${ladder} rank ${rank} ${name}: ${template} ${before} to ${before + added}`, () => {
      const w = play(ladder);
      const standing = w.make(template, ND, 100, 100);
      const other = w.make(unnamed, ND, 200, 100);
      const otherBefore = hp(other);
      expect(hp(standing)).toBe(before);
      buy(w, card(ladder, rank, name));
      expect(hp(standing), 'the unit already on the map').toBe(before + added);
      expect(hp(w.make(template, ND, 300, 100)), 'a unit made afterwards').toBe(before + added);
      expect(hp(other), 'a unit the card does not name').toBe(otherBefore);
    });
  }
});

// card, ladder, rank, template, weapon-bonus field, the multiplier afterwards
const BONUS: [string, string, number, string, 'damage' | 'range' | 'rateOfFire', number][] = [
  ['NullLongOptics', 'Standard', 4, 'u2050.Stalker', 'range', 1.1],
  ['OverclockedWeapons', 'Standard', 5, 'u2050.Stalker', 'rateOfFire', 1.15],
  ['PacketVolley', 'Swarm', 4, 'u2050.Packet', 'range', 1.2],
  ['SiegeOptics', 'Colossus', 3, 'u2050.Writ', 'range', 1.2],
  ['HeavyRounds', 'Colossus', 5, 'u2050.Writ', 'damage', 1.2],
  ['SentinelReach', 'Grid', 4, 'u2050.Sentinel', 'range', 1.2],
];

describe('Null trait cards: a weapon trait raises the field it names', () => {
  for (const [name, ladder, rank, template, field, factor] of BONUS) {
    it(`${ladder} rank ${rank} ${name}: ${template} ${field} x${factor}`, () => {
      const w = play(ladder);
      const standing = w.make(template, ND, 100, 100);
      const before = bonus(standing, field);
      buy(w, card(ladder, rank, name));
      expect(bonus(standing, field) / before, 'standing').toBeCloseTo(factor, 5);
      expect(bonus(w.make(template, ND, 300, 100), field) / before, 'made afterwards').toBeCloseTo(factor, 5);
    });
  }
});

// card, ladder, rank, factor, the product afterwards (a general's own factor counts)
const FACTORS: [string, string, number, string, number][] = [
  ['ZeroDraw', 'Standard', 5, 'upkeep', 0.75],
  ['EfficientCores', 'Standard', 2, 'upkeep', 0.85],
  ['DeepReactors', 'Standard', 4, 'power.output', 1.2],
  ['TapMastery', 'Standard', 4, 'tap.take', 1.34],
  ['TapMastery', 'Grid', 3, 'tap.take', 1.5 * 1.34],
  ['TitanCores', 'Colossus', 5, 'upkeep.large', 0.67 * 0.5],
  ['BatchLines', 'Swarm', 4, 'batch.print', 0.75],
];

describe('Null trait cards: a factor trait multiplies the factor it names', () => {
  for (const [name, ladder, rank, factor, product] of FACTORS) {
    it(`${ladder} rank ${rank} ${name}: ${factor} is ${product}`, () => {
      const w = play(ladder);
      buy(w, card(ladder, rank, name));
      expect(playerFactor(w.world, ND, factor)).toBeCloseTo(product, 5);
    });
  }
  it('Grid with Tap Mastery: a Tap in a Reactor (output 6) takes all 6 (the Mite takes 50 percent x 2.01, capped at 100), where Grid alone takes floor(6 x 75 / 100) = 4', () => {
    const w = play('Grid');
    const take = (): number => Math.floor((6 * Math.min(100, 50 * playerFactor(w.world, ND, 'tap.take'))) / 100);
    expect(take()).toBe(4);
    buy(w, card('Grid', 3, 'TapMastery'));
    expect(take()).toBe(6);
  });
});
