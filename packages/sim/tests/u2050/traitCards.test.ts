// 2050 generals, slice L2 (docs/plans/2050-generals-build.md section 4): every trait card of the Argent ladders, bought on the committed rules, changes the stat it names on a unit already on the
// map and on one made afterwards (a card's start veterancy is for units made afterwards only: a unit already standing keeps its rank). The ladder and rank of each card are the committed
// generals.json; the expected numbers are written out here.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { playerBuildTimeFactor, playerFactor } from '../../src/player/factors';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const GENERAL: Record<string, string | null> = { Standard: null, Skyward: 'u2050.Upgrade_GeneralSkyward', Hardlight: 'u2050.Upgrade_GeneralHardlight', Netrunner: 'u2050.Upgrade_GeneralNetrunner' };
const card = (ladder: string, rank: number, name: string): string => `u2050.Science_Card_${ladder}_R${rank}_${name}`;

/** An Argent player of `ladder`'s general with every rank and a point for each, and the world the cards are bought in. */
function play(ladder: string): U2050World {
  const w = u2050World(1);
  const general = GENERAL[ladder];
  if (general !== null && general !== undefined) w.world.services.economy.addPlayerUpgrade(ARGENT, general);
  w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 4000 });
  w.run(5);
  return w;
}
function buy(w: U2050World, science: string): void {
  w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science });
  w.run(2);
  expect(w.world.players[ARGENT]!.sciences.has(science), science).toBe(true);
}
const tpl = (w: U2050World, id: string) => w.world.content.template(id)!;
const hp = (o: SimObject): number => o.slots.body!.maxHealth;
const bonus = (o: SimObject, field: 'damage' | 'range' | 'rateOfFire'): number => o.slots.weapons!.bonusFor('primary')[field];

const FACTORS: [string, string, number, string, number][] = [
  // card, ladder, rank, factor, the product the player has afterwards (a general's own factor counts)
  ['WideMesh', 'Standard', 2, 'mesh.reach', 1.25],
  ['LinkedFire', 'Standard', 5, 'mesh.bonus', 2],
  ['HotPads', 'Skyward', 2, 'air.rearm', (4 / 3) * 1.25],
  ['DeepMesh', 'Netrunner', 2, 'mesh.bonus', 1.25 * 1.5],
  ['FullSpectrum', 'Netrunner', 5, 'mesh.reach', 1.25 * 1.5],
  ['RapidFabrication', 'Netrunner', 4, 'drone.replace', 0.5],
  ['WideMesh', 'Hardlight', 3, 'mesh.reach', 1.25],
  ['WideMesh', 'Netrunner', 4, 'mesh.reach', 1.25 * 1.25],
];

// card, ladder, rank, template, health before the card (with the general), added by the card, a unit the card does not name
const HEALTH: [string, string, number, string, number, number, string][] = [
  ['HardenedPlating', 'Standard', 4, 'u2050.Sabre', 240, 24, 'u2050.Shrike'],
  ['AirSuperiority', 'Skyward', 4, 'u2050.Talon', 173, 30, 'u2050.Longbow'],
  ['SkyFortress', 'Skyward', 5, 'u2050.Shrike', 316, 69, 'u2050.Sabre'],
  ['Bulwark', 'Hardlight', 3, 'u2050.RailBattery', 700, 140, 'u2050.Sabre'],
  ['HardLightPlating', 'Hardlight', 4, 'u2050.Sabre', 240, 24, 'u2050.Shrike'],
  ['LastLine', 'Hardlight', 5, 'u2050.RailBattery', 700, 210, 'u2050.Sabre'],
  ['DronePlating', 'Netrunner', 3, 'u2050.SwarmDrone', 90, 23, 'u2050.Sabre'],
  ['DronePlating', 'Netrunner', 3, 'u2050.Conductor', 175, 44, 'u2050.Sabre'], // the Conductor that commands the drones is named too (and the card then differs from a Zero Hour upgrade: the originality ratchet)
  ['HardLightPlating', 'Hardlight', 4, 'u2050.Foundry', 1400, 140, 'u2050.Shrike'], // structures too, for the same reason
];

// card, ladder, rank, template, weapon-bonus field, the multiplier afterwards
const BONUS: [string, string, number, string, 'damage' | 'range' | 'rateOfFire', number][] = [
  ['LongOptics', 'Standard', 4, 'u2050.Sabre', 'range', 1.1],
  ['Overclock', 'Standard', 5, 'u2050.Sabre', 'rateOfFire', 1.15],
  ['LongPods', 'Skyward', 3, 'u2050.Shrike', 'range', 1.15],
  ['StrafingRuns', 'Skyward', 4, 'u2050.Shrike', 'damage', 1.15],
  ['FortressGrid', 'Hardlight', 5, 'u2050.RailBattery', 'range', 1.25],
  ['SwarmDoctrine', 'Netrunner', 5, 'u2050.SwarmDrone', 'damage', 1.2],
];

describe('trait cards: a health trait changes units standing and units made later', () => {
  for (const [name, ladder, rank, template, before, added, unnamed] of HEALTH) {
    it(`${ladder} rank ${rank} ${name}: ${template} ${before} to ${before + added}`, () => {
      const w = play(ladder);
      const standing = w.make(template, ARGENT, 100, 100);
      const other = w.make(unnamed, ARGENT, 200, 100);
      const otherBefore = hp(other);
      expect(hp(standing)).toBe(before);
      buy(w, card(ladder, rank, name));
      expect(hp(standing), 'the unit already on the map').toBe(before + added);
      expect(hp(w.make(template, ARGENT, 300, 100)), 'a unit made afterwards').toBe(before + added);
      expect(hp(other), 'a unit the card does not name').toBe(otherBefore);
    });
  }
  it('Bulwark and Last Line reach the walls too, and Air Superiority only the Talon and the Shrike', () => {
    const wall = play('Hardlight');
    const w1 = wall.make('u2050.ArgentWall', ARGENT, 100, 100);
    buy(wall, card('Hardlight', 3, 'Bulwark'));
    expect(hp(w1)).toBe(540);
    const sky = play('Skyward');
    const mantis = sky.make('u2050.Mantis', ARGENT, 100, 100);
    const mantisBefore = hp(mantis);
    buy(sky, card('Skyward', 4, 'AirSuperiority'));
    expect(hp(mantis)).toBe(mantisBefore);
  });
});

describe('trait cards: a weapon bonus trait changes units standing and units made later, and no one else', () => {
  for (const [name, ladder, rank, template, field, multiplier] of BONUS) {
    it(`${ladder} rank ${rank} ${name}: ${template} ${field} x${multiplier}`, () => {
      const w = play(ladder);
      const standing = w.make(template, ARGENT, 100, 100);
      const rangeBefore = standing.slots.weapons!.rangeOf('primary');
      const base = bonus(standing, field); // 1, or the general's own tilt: percents add
      buy(w, card(ladder, rank, name));
      const after = base + (multiplier - 1);
      expect(bonus(standing, field), 'the unit already on the map').toBeCloseTo(after, 10);
      expect(bonus(w.make(template, ARGENT, 300, 100), field), 'a unit made afterwards').toBeCloseTo(after, 10);
      if (field === 'range') expect(standing.slots.weapons!.rangeOf('primary')).toBeGreaterThan(rangeBefore); // the reach itself grows
    });
  }
  it('Overcharged Pylons: the Hardlight Relay Pylon\'s arc gun deals 25 percent more, a Standard player\'s pylon is untouched', () => {
    const w = play('Hardlight');
    const pylon = w.make('u2050.RelayPylon', ARGENT, 100, 100);
    expect(bonus(pylon, 'damage')).toBe(1);
    buy(w, card('Hardlight', 2, 'OverchargedPylons'));
    expect(bonus(pylon, 'damage')).toBeCloseTo(1.25, 10);
    expect(bonus(w.make('u2050.RelayPylon', ARGENT, 300, 100), 'damage')).toBeCloseTo(1.25, 10);
    expect(bonus(w.make('u2050.Sabre', ARGENT, 400, 100), 'damage'), 'a unit the card does not name').toBe(1);
  });
  it('a card of one ladder moves nothing for a player of no card: the same Sabre is plain', () => {
    const w = play('Standard');
    expect(bonus(w.make('u2050.Sabre', ARGENT, 100, 100), 'range')).toBe(1);
  });
});

describe('trait cards: build time and the named factors are the player\'s', () => {
  const factorOf = (w: U2050World, id: string): number => playerBuildTimeFactor(w.world, ARGENT, tpl(w, id));
  it('Rapid Assembly: every unit (ground and air) takes 20 percent less time, structures the same', () => {
    const w = play('Standard');
    expect(factorOf(w, 'u2050.Sabre')).toBe(1);
    buy(w, card('Standard', 4, 'RapidAssembly'));
    for (const id of ['u2050.Sabre', 'u2050.Warden', 'u2050.Shrike']) expect(factorOf(w, id), id).toBeCloseTo(0.8, 10);
    expect(factorOf(w, 'u2050.RailBattery')).toBe(1);
  });
  it('Endless Sorties: aircraft take 40 percent less time, ground units the same', () => {
    const w = play('Skyward');
    buy(w, card('Skyward', 5, 'EndlessSorties'));
    expect(factorOf(w, 'u2050.Shrike')).toBeCloseTo(0.6, 10);
    expect(factorOf(w, 'u2050.Sabre')).toBe(1);
  });
  it('Rapid Fortification: defences take 30 percent less on top of the Hardlight general\'s 20', () => {
    const w = play('Hardlight');
    expect(factorOf(w, 'u2050.RailBattery')).toBeCloseTo(0.8, 10);
    buy(w, card('Hardlight', 4, 'RapidFortification'));
    expect(factorOf(w, 'u2050.RailBattery')).toBeCloseTo(0.56, 10);
    expect(factorOf(w, 'u2050.Sabre')).toBe(1);
  });
  it('Ghost Signals: the Hush, the Kite and the Cipher take 30 percent less, the rest the same', () => {
    const w = play('Netrunner');
    buy(w, card('Netrunner', 3, 'GhostSignals'));
    for (const id of ['u2050.Hush', 'u2050.Kite', 'u2050.Cipher']) expect(factorOf(w, id), id).toBeCloseTo(0.7, 10);
    expect(factorOf(w, 'u2050.Sabre')).toBe(1);
  });
  for (const [name, ladder, rank, factor, product] of FACTORS) {
    it(`${ladder} rank ${rank} ${name}: the ${factor} factor is ${product} (the general's own counts)`, () => {
      const w = play(ladder);
      const before = playerFactor(w.world, ARGENT, factor);
      buy(w, card(ladder, rank, name));
      expect(playerFactor(w.world, ARGENT, factor)).toBeCloseTo(product, 10);
      expect(playerFactor(w.world, ARGENT, factor)).not.toBe(before);
    });
  }
});

describe('trait cards: start veterancy is for the units made afterwards', () => {
  const level = (o: SimObject): string | undefined => o.slots.experience?.level;
  it('Veteran Crews: a vehicle made afterwards is Veteran, infantry and aircraft are not, and a vehicle already standing keeps its rank', () => {
    const w = play('Standard');
    const standing = w.make('u2050.Sabre', ARGENT, 100, 100);
    buy(w, card('Standard', 3, 'VeteranCrews'));
    expect(level(standing)).toBe('regular');
    expect(level(w.make('u2050.Sabre', ARGENT, 200, 100))).toBe('veteran');
    expect(level(w.make('u2050.Warden', ARGENT, 300, 100))).toBe('regular');
    expect(level(w.make('u2050.Shrike', ARGENT, 400, 100))).toBe('regular');
  });
  it('Field Command: every unit made afterwards is Veteran, a structure is not', () => {
    const w = play('Standard');
    buy(w, card('Standard', 5, 'FieldCommand'));
    for (const id of ['u2050.Sabre', 'u2050.Warden', 'u2050.Shrike']) expect(level(w.make(id, ARGENT, 100, 100)), id).toBe('veteran');
    expect(level(w.make('u2050.RailBattery', ARGENT, 200, 100))).toBe('regular');
  });
  it('Ace Wings: aircraft made afterwards are Veteran, ground units are not', () => {
    const w = play('Skyward');
    buy(w, card('Skyward', 3, 'AceWings'));
    expect(level(w.make('u2050.Shrike', ARGENT, 100, 100))).toBe('veteran');
    expect(level(w.make('u2050.Talon', ARGENT, 200, 100))).toBe('veteran');
    expect(level(w.make('u2050.Sabre', ARGENT, 300, 100))).toBe('regular');
  });
  it('another player\'s unit is not made Veteran by this player\'s card', () => {
    const w = play('Standard');
    buy(w, card('Standard', 5, 'FieldCommand'));
    expect(level(w.make('u2050.Sabre', 2, 100, 100))).toBe('regular');
  });
});
