// `crate.salvage` (EA SalvageCrateCollide.cpp:62-236): only a `salvager` collects it, and what it gives is chosen in EA's order: armour (no chance roll), weapon (chance), level (chance), money.
// Literal vectors: the stock SalvageCrate (WeaponChance 100 %, LevelChance 25 %, MinMoney 25, MaxMoney 75) in fixture:glaA; the armour and weapon sets of fxg.SalvagerFull
// (ONE: armour 80 %, gun 50; TWO: armour 60 %, gun 60; none: 100 %, gun 40).
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject } from '../../src';
import { executeSalvage } from '../../src/crates/salvage';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const hasCond = (o: SimObject, bit: number): boolean => ((o.conditions[bit >> 5] ?? 0) & (1 << (bit & 31))) !== 0;
// condition bits by name (packs/sim MODEL_CONDITIONS order)
import { conditionBit } from '@threat-command/packs/sim';
const cond = (o: SimObject, name: string): boolean => hasCond(o, conditionBit(name));

/** Edits the stock crate's chances (percent) and money range. */
const crateWith = (over: Record<string, number>) => (r: RulesetInput): RulesetInput => ({
  ...r,
  objects: r.objects?.map((o) => o.id !== 'fxg.SalvageCrate' ? o : { ...o, components: o.components?.map((c) => ({ ...c, config: { ...(c.config as object), ...over } })) }),
});

/** Puts the crate on the collector (the collide pass runs for a mover): the collector walks 40 units onto it. */
function pickUp(g: GlaAWorld, who: SimObject, crateAt = { x: 400, y: 400 }): SimObject {
  const crate = g.spawn('fxg.SalvageCrate', 0, crateAt.x, crateAt.y);
  who.pos.x = crateAt.x - 40;
  who.pos.y = crateAt.y;
  g.world.services.partition.update(who);
  g.world.enqueue({ type: 'move', player: who.owner, objects: [who.id], to: { x: crateAt.x, y: crateAt.y } });
  g.step(80);
  return crate;
}
const rngState = (g: GlaAWorld): string => g.world.rng.getState().join(',');
/** The compiled config of the stock crate module (percent converted to fractions). */
const crateConfig = (g: GlaAWorld) => g.world.content.template('fxg.SalvageCrate')!.components[0]!.config as Parameters<typeof executeSalvage>[1];

describe('crate.salvage: EA order', () => {
  it('1st pickup, a unit that salvages armour and weapons: ARMOUR first - the flag, the model condition, the event; the crate is used up', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
    g.step(1);
    const crate = pickUp(g, t);
    expect(t.slots.body!.hasArmorSetCondition!('crateUpgradeOne')).toBe(true);
    expect(cond(t, 'armorsetCrateupgradeOne')).toBe(true);
    expect(of(g.log, 'salvaged')).toEqual([expect.objectContaining({ crate: crate.id, by: t.id, kind: 'armor', amount: 0 })]);
    expect(of(g.log, 'crateCollected')).toHaveLength(1);
    expect((g.world.get(crate.id)?.status[0] ?? 1) & 1).toBe(1); // destroyed
    expect(t.slots.weapons!.hasWeaponSetCondition!('crateUpgradeOne')).toBe(false);
  });

  it('2nd pickup: armour ONE becomes TWO (the flag and the model condition swap)', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
    g.step(1);
    pickUp(g, t, { x: 400, y: 400 });
    pickUp(g, t, { x: 500, y: 500 });
    const body = t.slots.body!;
    expect(body.hasArmorSetCondition!('crateUpgradeOne')).toBe(false);
    expect(body.hasArmorSetCondition!('crateUpgradeTwo')).toBe(true);
    expect(cond(t, 'armorsetCrateupgradeOne')).toBe(false);
    expect(cond(t, 'armorsetCrateupgradeTwo')).toBe(true);
    expect(of(g.log, 'salvaged').map((e) => e.kind)).toEqual(['armor', 'armor']);
  });

  it('3rd and 4th pickups, armour at TWO: the WEAPON set, ONE then TWO, with the weapon model conditions; it is not money (mutation 7)', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
    g.step(1);
    for (let i = 0; i < 4; i++) pickUp(g, t, { x: 300 + i * 100, y: 400 });
    expect(of(g.log, 'salvaged').map((e) => e.kind)).toEqual(['armor', 'armor', 'weapon', 'weapon']);
    expect(t.slots.weapons!.hasWeaponSetCondition!('crateUpgradeTwo')).toBe(true);
    expect(t.slots.weapons!.hasWeaponSetCondition!('crateUpgradeOne')).toBe(false);
    expect(cond(t, 'weaponsetCrateupgradeTwo')).toBe(true);
    expect(cond(t, 'weaponsetCrateupgradeOne')).toBe(false);
    expect(g.world.players[1]!.money).toBe(5000); // no money came out of any of the four
  });

  it('5th pickup, fully upgraded: a LEVEL when the level chance passes (a trainable unit below heroic gains one)', () => {
    const g = glaAWorld({ ruleset: crateWith({ levelChancePercent: 100 }) });
    const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
    g.step(1);
    for (let i = 0; i < 5; i++) pickUp(g, t, { x: 300 + i * 100, y: 400 });
    expect(of(g.log, 'salvaged').map((e) => e.kind)).toEqual(['armor', 'armor', 'weapon', 'weapon', 'level']);
    expect(t.slots.experience!.level).toBe('veteran');
  });

  it('then MONEY: a draw between MinMoney and MaxMoney (25..75) for the collector\'s player', () => {
    const g = glaAWorld({ ruleset: crateWith({ levelChancePercent: 0 }) });
    const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
    g.step(1);
    for (let i = 0; i < 5; i++) pickUp(g, t, { x: 300 + i * 100, y: 400 });
    const last = of(g.log, 'salvaged').at(-1)!;
    expect(last.kind).toBe('money');
    expect(last.amount).toBeGreaterThanOrEqual(25);
    expect(last.amount).toBeLessThanOrEqual(75);
    expect(g.world.players[1]!.money).toBe(5000 + last.amount);
    expect(of(g.log, 'moneyChanged').at(-1)).toMatchObject({ player: 1, delta: last.amount, reason: 'crate' });
  });

  it('a heroic unit cannot gain a level: money instead', () => {
    const g = glaAWorld({ ruleset: crateWith({ levelChancePercent: 100 }) });
    const t = g.spawn('fxg.WeaponSalvager', 1, 100, 100);
    g.step(1);
    t.slots.experience!.setLevel('heroic');
    pickUp(g, t, { x: 300, y: 400 });
    pickUp(g, t, { x: 400, y: 400 });
    pickUp(g, t, { x: 500, y: 400 });
    expect(of(g.log, 'salvaged').map((e) => e.kind)).toEqual(['weapon', 'weapon', 'money']);
  });

  it('an untrainable unit that salvages neither armour nor weapons always gets money', () => {
    const g = glaAWorld({ ruleset: crateWith({ levelChancePercent: 100 }) });
    const t = g.spawn('fxg.PlainSalvager', 1, 100, 100);
    g.step(1);
    pickUp(g, t);
    expect(of(g.log, 'salvaged').map((e) => e.kind)).toEqual(['money']);
  });

  it('a weapon salvager skips armour; an armour salvager skips weapons (it goes on to level / money)', () => {
    const g = glaAWorld({ ruleset: crateWith({ levelChancePercent: 100 }) });
    const w = g.spawn('fxg.WeaponSalvager', 1, 100, 100);
    const a = g.spawn('fxg.ArmorSalvager', 1, 100, 700);
    g.step(1);
    pickUp(g, w, { x: 300, y: 100 });
    pickUp(g, a, { x: 300, y: 700 });
    pickUp(g, a, { x: 400, y: 700 });
    pickUp(g, a, { x: 500, y: 700 });
    const kinds = of(g.log, 'salvaged').map((e) => [e.by, e.kind]);
    expect(kinds).toEqual([[w.id, 'weapon'], [a.id, 'armor'], [a.id, 'armor'], [a.id, 'level']]);
  });
});

describe('crate.salvage: chances and the logic stream', () => {
  it('a 100 % chance draws no random number ("don\'t waste a random number"): the logic stream is untouched by a weapon pickup', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.WeaponSalvager', 1, 100, 100);
    g.step(1);
    const crate = g.spawn('fxg.SalvageCrate', 0, 400, 400);
    const before = rngState(g);
    const given = executeSalvage({ tick: g.world.tick, world: g.world, self: crate }, crateConfig(g), t);
    expect(given.kind).toBe('weapon');
    expect(rngState(g)).toBe(before);
  });

  it('a chance below 100 % draws once for the weapon and (when it fails) once for the level, then a money draw (50 % / 25 %, EA order)', () => {
    let draws = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const g = glaAWorld({ seed, ruleset: (r) => ({ ...crateWith({ weaponChancePercent: 50, levelChancePercent: 25, minMoney: 25, maxMoney: 75 })(r) }) });
      const t = g.spawn('fxg.WeaponSalvager', 1, 100, 100);
      g.step(1);
      const before = g.world.rng.getState();
      pickUp(g, t);
      const e = of(g.log, 'salvaged')[0]!;
      expect(['weapon', 'level', 'money']).toContain(e.kind);
      if (e.kind !== 'weapon') draws++;
      expect(g.world.rng.getState().join()).not.toBe(before.join());
    }
    expect(draws).toBeGreaterThan(5); // a 50 % branch falls through often enough
    expect(draws).toBeLessThan(40);
  });

  it('a constant money range (Min = Max) draws nothing for the amount and gives exactly that; a range draws once', () => {
    const g = glaAWorld({ ruleset: crateWith({ levelChancePercent: 0, minMoney: 40, maxMoney: 40 }) });
    const t = g.spawn('fxg.PlainSalvager', 1, 100, 100);
    g.step(1);
    const crate = g.spawn('fxg.SalvageCrate', 0, 400, 400);
    const before = rngState(g);
    const flat = executeSalvage({ tick: g.world.tick, world: g.world, self: crate }, crateConfig(g), t);
    expect(flat).toEqual({ kind: 'money', amount: 40 });
    expect(rngState(g)).toBe(before);
    const h = glaAWorld({ ruleset: crateWith({ levelChancePercent: 0 }) });
    const u = h.spawn('fxg.PlainSalvager', 1, 100, 100);
    h.step(1);
    const c2 = h.spawn('fxg.SalvageCrate', 0, 400, 400);
    const b2 = rngState(h);
    const ranged = executeSalvage({ tick: h.world.tick, world: h.world, self: c2 }, crateConfig(h), u);
    expect(ranged.amount).toBeGreaterThanOrEqual(25);
    expect(ranged.amount).toBeLessThanOrEqual(75);
    expect(rngState(h)).not.toBe(b2);
  });

  it('is deterministic: the same seed gives the same pickups', () => {
    const run = (): string => {
      const g = glaAWorld({ seed: 7, ruleset: crateWith({ levelChancePercent: 100 }) });
      const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
      g.step(1);
      for (let i = 0; i < 7; i++) pickUp(g, t, { x: 200 + i * 80, y: 400 });
      return JSON.stringify(of(g.log, 'salvaged').map((e) => [e.kind, e.amount]));
    };
    expect(run()).toBe(run());
  });
});

describe('crate.salvage: who may collect', () => {
  it('a unit that is not a salvager does not pick it up (the crate stays)', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.NotSalvager', 1, 100, 100);
    g.step(1);
    const crate = pickUp(g, t);
    expect(of(g.log, 'salvaged')).toHaveLength(0);
    expect((g.world.get(crate.id)!.status[0] ?? 0) & 1).toBe(0);
  });

  it('an enemy salvager collects it just the same (the crate is nobody\'s)', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.PlainSalvager', 2, 100, 100);
    g.step(1);
    pickUp(g, t);
    expect(of(g.log, 'salvaged')).toHaveLength(1);
    expect(of(g.log, 'salvaged')[0]!.by).toBe(t.id);
  });

  it('a neutral object never collects (CrateCollide: nothing neutral)', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.PlainSalvager', 0, 100, 100);
    g.step(1);
    pickUp(g, t);
    expect(of(g.log, 'salvaged')).toHaveLength(0);
  });
});

describe('what the salvage flags do', () => {
  it('armour ONE takes 80 % and TWO 60 % of a hit (the armour set follows the flag)', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.SalvagerFull', 1, 100, 100);
    g.step(1);
    const hit = (): number => { t.slots.body!.changeHealth(1000); const before = t.slots.body!.health; g.world.damage(t.id, { source: null, sourcePlayer: null, damageType: 'armorPiercing', deathType: 'normal', amount: 100, weapon: null }); return before - t.slots.body!.health; };
    expect(hit()).toBe(100);
    pickUp(g, t, { x: 300, y: 400 });
    expect(hit()).toBe(80);
    pickUp(g, t, { x: 400, y: 400 });
    expect(hit()).toBe(60);
  });

  it('weapon ONE swaps the primary for the 50 damage gun, TWO for the 60 damage gun', () => {
    const g = glaAWorld();
    const t = g.spawn('fxg.WeaponSalvager', 1, 100, 100);
    g.step(1);
    // WeaponSalvager has only the base weapon set: the flag is set (EA sets it whatever the sets are) and the set the unit has stays
    pickUp(g, t, { x: 300, y: 400 });
    expect(t.slots.weapons!.hasWeaponSetCondition!('crateUpgradeOne')).toBe(true);
    const f = glaAWorld();
    const full = f.spawn('fxg.SalvagerFull', 1, 100, 100);
    f.step(1);
    expect(full.slots.weapons!.def('primary')!.id).toBe('fx.TankGun');
    full.slots.weapons!.setWeaponSetCondition('crateUpgradeOne', true);
    expect(full.slots.weapons!.def('primary')!.id).toBe('fxg.GunC1');
    full.slots.weapons!.setWeaponSetCondition('crateUpgradeOne', false);
    full.slots.weapons!.setWeaponSetCondition('crateUpgradeTwo', true);
    expect(full.slots.weapons!.def('primary')!.id).toBe('fxg.GunC2');
  });
});

describe('the crate a GLA kill drops (death.dropCrate, KilledByType = SALVAGER, KillerScience = SCIENCE_GLA)', () => {
  const kill = (g: GlaAWorld, killer: SimObject): void => {
    const tank = g.spawn('fxg.DropTank', 2, killer.pos.x + 60, killer.pos.y);
    g.world.enqueue({ type: 'attackObject', player: killer.owner, objects: [killer.id], target: tank.id });
    g.step(120);
  };
  const crates = (g: GlaAWorld): SimObject[] => g.world.objects().filter((o) => o.template.id === 'fxg.SalvageCrate' && ((o.status[0] ?? 0) & 1) === 0);

  it('a salvager of a player with SCIENCE_GLA that kills the vehicle makes one salvage crate where it died', () => {
    const g = glaAWorld();
    const killer = g.spawn('fxg.SalvagerFull', 1, 300, 300);
    g.step(1);
    kill(g, killer);
    expect(crates(g)).toHaveLength(1);
    expect(crates(g)[0]!.owner).toBe(0);
  });

  it('a killer that is not a salvager makes none', () => {
    const g = glaAWorld();
    const killer = g.spawn('fxg.Hunter', 1, 300, 300);
    g.step(1);
    kill(g, killer);
    expect(crates(g)).toHaveLength(0);
  });

  it('a salvager whose player lacks the science makes none', () => {
    const g = glaAWorld();
    g.world.players[1]!.sciences.delete('fxg.SCIENCE_Gla');
    const killer = g.spawn('fxg.SalvagerFull', 1, 300, 300);
    g.step(1);
    kill(g, killer);
    expect(crates(g)).toHaveLength(0);
  });
});
