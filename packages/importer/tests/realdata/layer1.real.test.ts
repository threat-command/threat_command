// Fidelity layer 1 (plan section 7 criterion 3, 8.2): every layer-1 value of every entry in the ruleset built
// from solar.io's stock install equals a second, independent reading of the raw INI (oracle/iniOracle.ts). Local only.
// Reads the install READ ONLY. Each test asserts how many values it compared, so a loop over nothing cannot pass.
import type { ArmorEntryV0, LocomotorEntryV0, ObjectEntryV0, UpgradeEntryV0, WeaponEntryV0 } from '@threat-command/packs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { fsDirectory } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { buildRuleset } from '../../src/rules/buildRuleset';
import type { RulesetBuild } from '../../src/rules/contracts';
import { moduleRow } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';
import { EA_DAMAGE_TYPES, engineDamageName, readOracle } from './oracle/iniOracle';
import type { Oracle } from './oracle/iniOracle';

defineRealGuard();

/** Collects every disagreement; the test then fails with the first few spelled out. */
class Compare {
  count = 0;
  readonly bad: string[] = [];
  eq(what: string, actual: unknown, expected: unknown): void {
    this.count++;
    if (actual !== expected) this.bad.push(`${what}: ruleset ${String(actual)}, oracle ${String(expected)}`);
  }
  done(): void {
    expect(this.bad.slice(0, 12)).toEqual([]);
  }
}

describeReal('real data: layer-1 values against an independent reading of the INI', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let oracle: Oracle;
  let build: RulesetBuild;
  const entries = <E extends { id: string }>(kind: string): Map<string, E> =>
    new Map((build.files.get(kind as never)!.entries as E[]).map((e) => [e.id, e]));

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    const gd = await openGameData(zh, base, { profile: 'stock' });
    oracle = await readOracle(gd.vfs);
    build = buildRuleset(await loadRulesSource(gd.vfs, moduleRow), { text: null, modules: moduleRow, generator: { name: 'gen-importer', version: 'layer1-test' } });
  }, 120_000);
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  it('GEN-C-L1-1: objects: cost, refund, build time, vision, shroud clearing, max and initial health of every object', () => {
    const objects = entries<ObjectEntryV0>('objects');
    expect(objects.size).toBe(2114);
    expect(oracle.objects.size).toBe(2114);
    const c = new Compare();
    let withCost = 0;
    for (const [name, o] of oracle.objects) {
      const e = objects.get(`zh.${name}`);
      if (!e) {
        c.bad.push(`${name}: not in the ruleset`);
        continue;
      }
      if (o.hasBuildCost) withCost++;
      c.eq(`${name} cost.money`, e.cost.money, o.cost);
      c.eq(`${name} cost.refund`, e.cost.refund, o.refund);
      c.eq(`${name} cost.buildTimeSec`, e.cost.buildTimeSec, o.buildTime);
      c.eq(`${name} vision.range`, e.vision.range, o.vision);
      c.eq(`${name} vision.shroudClearRange`, e.vision.shroudClearRange, o.shroud);
      const bodies = e.components.filter((x) => x.type.startsWith('body.'));
      c.eq(`${name} body count`, bodies.length, 1);
      c.eq(`${name} body.maxHealth`, bodies[0]?.config.maxHealth, o.maxHealth);
      c.eq(`${name} body.initialHealth`, bodies[0]?.config.initialHealth, o.initialHealth);
    }
    c.done();
    expect(withCost).toBeGreaterThanOrEqual(570); // objects whose INI states a BuildCost (own or from the parent)
    expect(c.count).toBe(2114 * 8);
  });

  it('GEN-C-L1-2: reskins take their cost, build time and health from the parent, not from DefaultThingTemplate', () => {
    const objects = entries<ObjectEntryV0>('objects');
    const c = new Compare();
    let reskinsWithCost = 0;
    for (const [name, o] of oracle.objects) {
      if (!/Tank.*(Red|Blue|Green)|Chassis(Two|Three)/.test(name) && !o.hasBuildCost) continue;
      const e = objects.get(`zh.${name}`)!;
      if (o.cost > 0) reskinsWithCost++;
      c.eq(`${name} cost`, e.cost.money, o.cost);
    }
    c.done();
    expect(reskinsWithCost).toBeGreaterThanOrEqual(570);
    // Technical chassis two and three are reskins of chassis one; each must share chassis one's numbers.
    const one = objects.get('zh.GLAVehicleTechnicalChassisOne')!;
    for (const n of ['zh.GLAVehicleTechnicalChassisTwo', 'zh.GLAVehicleTechnicalChassisThree']) {
      const r = objects.get(n)!;
      expect([r.cost, r.vision]).toEqual([one.cost, one.vision]);
    }
  });

  it('GEN-C-L1-3: weapons: damage, radii, ranges, delay, clip, clip reload and projectile speed of every weapon', () => {
    const weapons = entries<WeaponEntryV0>('weapons');
    expect(weapons.size).toBe(363);
    expect(oracle.weapons.size).toBe(363);
    const c = new Compare();
    let withRange = 0;
    for (const [name, w] of oracle.weapons) {
      const e = weapons.get(`zh.${name}`);
      if (!e) {
        c.bad.push(`${name}: not in the ruleset`);
        continue;
      }
      if (w.hasRange) withRange++;
      c.eq(`${name} damage.primary`, e.damage.primary, w.primary);
      c.eq(`${name} damage.primaryRadius`, e.damage.primaryRadius, w.primaryRadius);
      c.eq(`${name} damage.secondary`, e.damage.secondary, w.secondary);
      c.eq(`${name} damage.secondaryRadius`, e.damage.secondaryRadius, w.secondaryRadius);
      c.eq(`${name} range`, e.range, w.range);
      c.eq(`${name} minRange`, e.minRange, w.minRange);
      c.eq(`${name} delay.min`, e.delayBetweenShotsMs.min, w.delayMin);
      c.eq(`${name} delay.max`, e.delayBetweenShotsMs.max, w.delayMax);
      c.eq(`${name} clipSize`, e.clipSize, w.clipSize);
      c.eq(`${name} clipReloadMs`, e.clipReloadMs, w.clipReloadMs);
      c.eq(`${name} projectileSpeed`, e.projectileSpeed, w.projectileSpeed);
    }
    c.done();
    expect(withRange).toBeGreaterThanOrEqual(330); // weapons whose INI states an AttackRange
    expect(c.count).toBe(363 * 11);
  });

  it('GEN-C-L1-4: locomotors: speeds, accelerations, turn rates and lift of every locomotor, damaged values defaulting to the undamaged ones', () => {
    const locos = entries<LocomotorEntryV0>('locomotors');
    expect(locos.size).toBe(182);
    expect(oracle.locomotors.size).toBe(182);
    const c = new Compare();
    for (const [name, l] of oracle.locomotors) {
      const e = locos.get(`zh.${name}`);
      if (!e) {
        c.bad.push(`${name}: not in the ruleset`);
        continue;
      }
      c.eq(`${name} speed`, e.speed, l.speed);
      c.eq(`${name} speedDamaged`, e.speedDamaged, l.speedDamaged);
      c.eq(`${name} acceleration`, e.acceleration, l.acceleration);
      c.eq(`${name} accelerationDamaged`, e.accelerationDamaged, l.accelerationDamaged);
      c.eq(`${name} turnRate`, e.turnRateDegPerSec, l.turnRate);
      c.eq(`${name} turnRateDamaged`, e.turnRateDamagedDegPerSec, l.turnRateDamaged);
      c.eq(`${name} lift`, e.lift, l.lift);
      c.eq(`${name} liftDamaged`, e.liftDamaged, l.liftDamaged);
      c.eq(`${name} minSpeed`, e.minSpeed, l.minSpeed);
      if (l.braking !== undefined) c.eq(`${name} braking`, e.braking, l.braking);
      if (l.minTurnSpeed !== undefined) c.eq(`${name} minTurnSpeed`, e.minTurnSpeed, l.minTurnSpeed);
    }
    c.done();
    expect(c.count).toBeGreaterThanOrEqual(182 * 9);
  });

  it('GEN-C-L1-5: armours: the percent of all 38 damage types of every armour, lines applied in order with DEFAULT setting all', () => {
    const armors = entries<ArmorEntryV0>('armors');
    expect(armors.size).toBe(53);
    expect(oracle.armors.size).toBe(53);
    expect(EA_DAMAGE_TYPES).toHaveLength(38);
    const c = new Compare();
    for (const [name, pct] of oracle.armors) {
      const e = armors.get(`zh.${name}`);
      if (!e) {
        c.bad.push(`${name}: not in the ruleset`);
        continue;
      }
      expect(Object.keys(e.damagePercent)).toHaveLength(38);
      for (const t of EA_DAMAGE_TYPES) c.eq(`${name} ${t}`, e.damagePercent[engineDamageName(t)], pct[engineDamageName(t)]);
    }
    c.done();
    expect(c.count).toBe(53 * 38);
  });

  it('GEN-C-L1-6: upgrades: cost and build time of every upgrade the INI defines (DefaultUpgrade fills what is absent), and the three built-in ones', () => {
    const upgrades = entries<UpgradeEntryV0>('upgrades');
    expect(upgrades.size).toBe(84);
    expect(oracle.upgrades.size).toBe(81);
    const c = new Compare();
    for (const [name, u] of oracle.upgrades) {
      const e = upgrades.get(`zh.${name}`);
      if (!e) {
        c.bad.push(`${name}: not in the ruleset`);
        continue;
      }
      c.eq(`${name} cost`, e.cost.money, u.cost);
      c.eq(`${name} buildTime`, e.cost.buildTimeSec, u.buildTime);
    }
    c.done();
    expect(c.count).toBe(81 * 2);
    // created in code, free and instant (ThingTemplate.cpp), flagged builtin; nothing else is
    const builtin = [...upgrades.values()].filter((u) => u.builtin).map((u) => [u.id, u.cost.money, u.cost.buildTimeSec]);
    expect(builtin).toEqual([['zh.Upgrade_Veterancy_ELITE', 0, 0], ['zh.Upgrade_Veterancy_HEROIC', 0, 0], ['zh.Upgrade_Veterancy_VETERAN', 0, 0]]);
  });
});
