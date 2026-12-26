// compileContent (plan 5.10, WP-A acceptance criterion 3): conversions applied to weapons, locomotors, armours, component
// configs and globals; deterministic template indexing; tolerance of v0 placeholder configs. Literals are hand-computed.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import type { GameDataEntryV0 } from '@threat-command/packs';
import { DEFAULT_GAME_DATA, canonicalJson, compileContent, compileGameData, contentHashOf, rulesetFromFiles } from '../../src';
import { realPacks } from '../../../../tests/realData';

const RULES: RulesetInput = {
  objects: [
    {
      id: 'x.Zed',
      kinds: ['vehicle'],
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
      vision: { range: 150 },
      experience: { value: [100, 100, 200, 400], required: [0, 200, 300, 600], trainable: true },
      cost: { buildTimeSec: 2.1 },
      armorSets: [{ key: '', conditions: [], armor: 'x.Armor' }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'x.Gun' }], shareReloadTime: true }],
      locomotorSets: [{ set: 'normal', refs: ['x.Loco'] }],
      components: [
        { key: 'm1', type: 'body.active', config: { maxHealth: 480, initialHealth: 480 } },
        { key: 'm2', type: 'ai.basic', config: {} },
        { key: 'm3', type: 'turretish', config: { turnRateDegPerSec: 180, moodCheckRateMs: 2000, speedPerSec: 30, accelPerSec2: 900 } },
      ],
    },
    { id: 'x.Air', kinds: ['aircraft', 'canAttack'], components: [] },
    { id: 'x.Alpha', components: [] },
  ],
  weapons: [
    {
      id: 'x.Gun',
      damage: { primary: 80, primaryRadius: 5, secondary: 20, secondaryRadius: 10, type: 'armorPiercing', deathType: 'normal' },
      range: 175,
      projectile: 'x.Shell',
      projectileSpeed: 300,
      delayBetweenShotsMs: { min: 300, max: 300 },
      clipSize: 2,
      clipReloadMs: 2000,
      preAttackDelayMs: 100,
      bonuses: [{ condition: 'playerUpgrade', field: 'damage', percent: 125 }],
      scatter: { radius: 10, vsInfantryRadius: 15 },
      shotsPerBarrel: 1,
    },
  ],
  armors: [{ id: 'x.Armor', damagePercent: { armorPiercing: 100, flame: 25, unresistable: 100 } }],
  locomotors: [
    { id: 'x.Loco', surfaces: ['air'], speed: 120, acceleration: 60, braking: 240, lift: 120, turnRateDegPerSec: 180, preferredHeight: 100, appearance: 'hover', zAxis: 'surfaceRelativeHeight', closeEnoughDist: 3, wanderWidthFactorPercent: 50 },
  ],
};

describe('compileContent: templates', () => {
  const c = compileContent(RULES);

  it('indexes templates by id in UTF-16 order, whatever the input order, and looks them up by id', () => {
    expect(c.templates.map((t) => t.id)).toEqual(['x.Air', 'x.Alpha', 'x.Zed']);
    expect(c.templates.map((t) => t.index)).toEqual([0, 1, 2]);
    expect(c.template('x.Zed')?.index).toBe(2);
    expect(c.template('x.Nope')).toBeUndefined();
    const reversed = compileContent({ ...RULES, objects: [...RULES.objects].reverse() });
    expect(reversed.templates.map((t) => t.id)).toEqual(c.templates.map((t) => t.id));
  });

  it('copies geometry, kinds, vision, experience and the three set lists', () => {
    const t = c.template('x.Zed')!;
    expect(t.geometry).toEqual({ shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 });
    expect(t.kinds).toEqual(['vehicle']);
    expect(t.visionRange).toBe(150);
    expect(t.experience).toEqual({ value: [100, 100, 200, 400], required: [0, 200, 300, 600], trainable: true });
    expect(t.armorSets).toEqual([{ key: '', conditions: [], armor: 'x.Armor' }]);
    expect(t.weaponSets).toEqual([{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'x.Gun' }], shareReloadTime: true, lockSharedAcrossSets: false }]);
    expect(t.locomotorSets).toEqual([{ set: 'normal', refs: ['x.Loco'] }]);
  });

  it('puts aircraft on the air layer and everything else on the ground', () => {
    expect(c.template('x.Air')?.layer).toBe('air');
    expect(c.template('x.Zed')?.layer).toBe('ground');
  });

  it('defaults an object without geometry to a unit sphere and without experience to zeros', () => {
    const t = c.template('x.Alpha')!;
    expect(t.geometry).toEqual({ shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 });
    expect(t.experience).toEqual({ value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false });
    expect(t.visionRange).toBe(0);
  });

  it('keeps components in ruleset order; body configs pass through; named fields convert and rename', () => {
    const t = c.template('x.Zed')!;
    expect(t.components.map((x) => x.type)).toEqual(['body.active', 'ai.basic', 'turretish']);
    expect(t.components[0]?.config).toEqual({ maxHealth: 480, initialHealth: 480 });
    expect(t.components[1]?.config).toEqual({}); // v0 placeholder tolerated
    expect(t.components[2]?.config).toEqual({
      accelPerTick2: 1,
      moodCheckRateTicks: 60,
      speedPerTick: 1,
      turnRateRadPerTick: expect.closeTo(0.10471975511965977, 15),
    });
  });
});

describe('compileContent: weapons, armours, locomotors', () => {
  const c = compileContent(RULES);

  it('weapons: ms to ticks, speed per tick, percent to multiplier, unknown v1 fields into native', () => {
    const w = c.weapons?.get('x.Gun');
    expect(w).toMatchObject({
      primaryDamage: 80, primaryRadius: 5, secondaryDamage: 20, secondaryRadius: 10, damageType: 'armorPiercing', deathType: 'normal',
      range: 175, minRange: 0, projectile: 'x.Shell', projectileSpeed: 10, delayMinTicks: 9, delayMaxTicks: 9, clipSize: 2,
      clipReloadTicks: 60, preAttackDelayTicks: 3, autoReload: 'yes', preAttackType: 'perShot', targets: ['ground'],
    });
    expect(w?.bonuses).toEqual([{ condition: 'playerUpgrade', field: 'damage', multiplier: 1.25 }]);
    expect(w?.radiusDamageAffects).toEqual(['allies', 'enemies', 'neutrals']);
    expect(w?.native).toEqual({ scatter: { radius: 10, vsInfantryRadius: 15 }, shotsPerBarrel: 1 });
  });

  it('a weapon with no projectile speed is instant (999999 per second)', () => {
    const k = compileContent({ objects: [], weapons: [{ id: 'x.Instant', damage: { primary: 1, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'normal', deathType: 'normal' }, range: 1, delayBetweenShotsMs: { min: 0, max: 0 } }] });
    expect(k.weapons?.get('x.Instant')?.projectileSpeed).toBeCloseTo(33333.3, 6);
  });

  it('armours: damage percent to multiplier, keys sorted', () => {
    expect(c.armors?.get('x.Armor')?.multiplier).toEqual({ armorPiercing: 1, flame: 0.25, unresistable: 1 });
    expect(Object.keys(c.armors?.get('x.Armor')?.multiplier ?? {})).toEqual(['armorPiercing', 'flame', 'unresistable']);
  });

  it('locomotors: per second to per tick, per second squared to per tick squared, degrees to radians', () => {
    const l = c.locomotors?.get('x.Loco');
    expect(l?.speed).toBe(4);
    expect(l?.speedDamaged).toBe(4); // missing damaged values take the undamaged ones
    expect(l?.acceleration).toBeCloseTo(1 / 15, 15);
    expect(l?.braking).toBeCloseTo(240 / 900, 15);
    expect(l?.lift).toBeCloseTo(120 / 900, 15);
    expect(l?.turnRate).toBeCloseTo(0.10471975511965977, 15);
    expect(l?.preferredHeight).toBe(100);
    expect(l?.zAxis).toBe('surfaceRelativeHeight');
    expect(l?.native).toEqual({ closeEnoughDist: 3, wanderWidthFactorFraction: 0.5 });
  });
});

describe('compileGameData', () => {
  it('without an entry the stock defaults apply', () => {
    expect(compileGameData(undefined)).toBe(DEFAULT_GAME_DATA);
    expect(compileContent({ objects: [] }).gameData).toEqual(DEFAULT_GAME_DATA);
  });

  it('converts the importer-shaped entry (gen.rules/1): nested ai block, INI percents, weapon-bonus table', () => {
    const entry: GameDataEntryV0 = {
      id: 'zh.GameData', gravity: -64, unitDamagedThreshold: 0.6, unitReallyDamagedThreshold: 0.3, partitionCellSize: 50,
      movementPenaltyDamageState: 'reallyDamaged', baseRegenHealthPercentPerSecond: 0.3, baseRegenDelayMs: 3000, defaultStartingCash: 10000,
      defaultStructureRubbleHeight: 10,
      healthBonusPercent: { regular: 100, veteran: 150, elite: 130, heroic: 150 },
      weaponBonuses: [
        { condition: 'garrisoned', field: 'range', percent: 133 },
        { condition: 'elite', field: 'rateOfFire', percent: 200 },
        { condition: 'elite', field: 'damage', percent: 120 },
      ],
      ai: {
        guardInnerModifierAi: 1.2, guardOuterModifierAi: 1.4, guardInnerModifierHuman: 1.9, guardOuterModifierHuman: 2.3,
        guardChaseUnitsDurationMs: 12000, guardEnemyScanRateMs: 700, guardEnemyReturnScanRateMs: 1400, alertRangeModifier: 1.1,
        aggressiveRangeModifier: 1.5, attackPriorityDistanceModifier: 100, forceIdleMs: 67, attackUsesLineOfSight: true,
        attackIgnoreInsignificantBuildings: true, enableRepulsors: true, repulsedDistance: 150, wallHeight: 43, maxRetaliationDistance: 200,
        retaliationFriendsRadius: 120, infantryPathfindDiameter: 4, vehiclePathfindDiameter: 8, minInfantryForGroup: 3, minVehiclesForGroup: 3,
        minDistanceForGroup: 100, distanceRequiresGroup: 500,
      },
      unmapped: [],
    };
    const g = compileGameData(entry);
    expect(g.gravity).toBeCloseTo(-0.07111111111111111, 15);
    expect(g.unitDamagedThreshold).toBe(0.6);
    expect(g.unitReallyDamagedThreshold).toBe(0.3);
    expect(g.partitionCellSize).toBe(50);
    // every value differs from the stock default, so a field read under the wrong name cannot pass by falling back
    expect(g.guardChaseTicks).toBe(360);
    expect(g.guardEnemyScanTicks).toBe(21);
    expect(g.guardEnemyReturnScanTicks).toBe(42);
    expect(g.forceIdleTicks).toBe(3);
    expect(g.guardInnerModifierAi).toBe(1.2);
    expect(g.guardOuterModifierAi).toBe(1.4);
    expect(g.guardInnerModifierHuman).toBe(1.9);
    expect(g.guardOuterModifierHuman).toBe(2.3);
    expect(g.infantryPathfindDiameter).toBe(4);
    expect(g.vehiclePathfindDiameter).toBe(8);
    expect(g.veterancyHealthBonus).toEqual({ regular: 1, veteran: 1.5, elite: 1.3, heroic: 1.5 });
    // veterancy rows come from the table; a level the table lacks keeps the stock row
    expect(g.veterancyWeaponBonus.elite).toEqual({ rateOfFire: 2, damage: 1.2 });
    expect(g.veterancyWeaponBonus.veteran).toEqual({ rateOfFire: 1.2, damage: 1.1 });
    expect(g.weaponBonuses).toEqual([
      { condition: 'garrisoned', field: 'range', multiplier: 1.33 },
      { condition: 'elite', field: 'rateOfFire', multiplier: 2 },
      { condition: 'elite', field: 'damage', multiplier: 1.2 },
    ]);
    // the mood-check rate is not a game-data field: it comes from each ai.basic config (`moodCheckRateMs`)
    expect(g.moodAttackCheckRateTicks).toBe(60);
  });

  it('a partial entry keeps the stock default for every missing field', () => {
    const g = compileGameData({ gravity: -32, ai: { guardChaseUnitsDurationMs: 1000 } });
    expect(g.gravity).toBeCloseTo(-32 / 900, 15);
    expect(g.guardChaseTicks).toBe(30);
    expect(g.guardEnemyScanTicks).toBe(DEFAULT_GAME_DATA.guardEnemyScanTicks);
    expect(g.weaponBonuses).toEqual(DEFAULT_GAME_DATA.weaponBonuses);
  });

  it('the stock defaults are the verified GameData values (plan 3.4, 3.5, 3.6)', () => {
    expect(DEFAULT_GAME_DATA.gravity).toBeCloseTo(-64 / 900, 15);
    expect(DEFAULT_GAME_DATA.unitDamagedThreshold).toBe(0.7);
    expect(DEFAULT_GAME_DATA.unitReallyDamagedThreshold).toBe(0.35);
    expect(DEFAULT_GAME_DATA.partitionCellSize).toBe(40);
    expect(DEFAULT_GAME_DATA.veterancyHealthBonus).toEqual({ regular: 1, veteran: 1.2, elite: 1.3, heroic: 1.5 });
    expect(DEFAULT_GAME_DATA.veterancyWeaponBonus.veteran).toEqual({ rateOfFire: 1.2, damage: 1.1 });
    expect(DEFAULT_GAME_DATA.moodAttackCheckRateTicks).toBe(60);
    expect(DEFAULT_GAME_DATA.guardChaseTicks).toBe(300);
  });
});

/** The same data with every object's keys in reverse insertion order. */
function reverseKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(reverseKeys);
  if (typeof v !== 'object' || v === null) return v;
  const o = v as Record<string, unknown>;
  return Object.fromEntries(Object.keys(o).reverse().map((k) => [k, reverseKeys(o[k])]));
}

describe('content hash and input checks', () => {
  it('is 8 hex digits, stable for the same input, independent of key order, and changes with any value', () => {
    const h = compileContent(RULES).contentHash;
    expect(h).toMatch(/^[0-9a-f]{8}$/);
    expect(compileContent(RULES).contentHash).toBe(h);
    expect(contentHashOf(reverseKeys(RULES) as RulesetInput)).toBe(contentHashOf(RULES));
    const changed = structuredClone(RULES) as { weapons: { range: number }[] } & RulesetInput;
    changed.weapons[0]!.range = 176;
    expect(contentHashOf(changed)).not.toBe(h);
  });

  it('canonicalJson sorts keys at every depth and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: undefined } })).toBe('{"a":{"d":[3,{"x":2,"y":1}]},"b":1}');
  });

  it('rejects duplicate object ids', () => {
    expect(() => compileContent({ objects: [{ id: 'a' }, { id: 'a' }] })).toThrow(/duplicate object id "a"/);
  });

  it('rulesetFromFiles reads the entries of each kind and tolerates missing kinds', () => {
    const r = rulesetFromFiles({ objects: { entries: [{ id: 'o' }] }, weapons: { entries: [] }, gameData: { entries: [{ id: 'g', gravity: -32 }] } });
    expect(r.objects).toEqual([{ id: 'o' }]);
    expect(r.armors).toEqual([]);
    expect(r.gameData).toMatchObject({ gravity: -32 });
    expect(compileContent(r).gameData.gravity).toBeCloseTo(-32 / 900, 15);
  });
});

// Real data: the pack from `threat-command import --profile stock` (GEN_PACKS, default /private/tmp/gen-packs-a). Skipped when absent,
// failing under GEN_REAL_REQUIRED=1.
const real = realPacks({ label: 'compileContent on the real ruleset', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const rulesDir = join(PACKS, 'zh-rules', 'rules');
const haveReal = existsSync(join(rulesDir, 'objects.json'));

describe.skipIf(!haveReal && process.env.GEN_REAL_REQUIRED !== '1')('compileContent on the real ruleset (v0 or v1 pack)', () => {
  it('compiles every object, tolerates the placeholder configs, and matches the verified scenario facts (plan 3.8)', () => {
    expect(haveReal, `no pack at ${rulesDir}`).toBe(true);
    const files: Record<string, { entries: unknown[] }> = {};
    for (const kind of ['objects', 'weapons', 'armors', 'locomotors']) files[kind] = JSON.parse(readFileSync(join(rulesDir, `${kind}.json`), 'utf8')) as { entries: unknown[] };
    const c = compileContent(rulesetFromFiles(files));
    expect(c.templates.length).toBeGreaterThan(2000);
    expect(c.templates.length).toBeLessThan(65536);

    const crusader = c.template('zh.AmericaTankCrusader')!;
    expect(crusader.geometry).toEqual({ shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 });
    expect(crusader.visionRange).toBe(150);
    expect(crusader.layer).toBe('ground');
    expect(crusader.components.find((x) => x.type === 'body.active')?.config).toMatchObject({ maxHealth: 480, initialHealth: 480 }); // v1 adds the subdual fields
    expect(crusader.weaponSets?.[0]?.weapons[0]?.ref).toBe('zh.CrusaderTankGun');

    const gun = c.weapons!.get('zh.CrusaderTankGun')!;
    expect(gun.primaryDamage).toBe(60);
    expect(gun.range).toBe(150);
    expect(gun.delayMinTicks).toBe(60); // 2000 ms
    expect(gun.projectileSpeed).toBeCloseTo(400 / 30, 12);

    const overlordGun = c.weapons!.get('zh.OverlordTankGun')!;
    expect([overlordGun.primaryDamage, overlordGun.secondaryDamage, overlordGun.range, overlordGun.clipSize]).toEqual([80, 20, 175, 2]);
    expect([overlordGun.delayMinTicks, overlordGun.clipReloadTicks]).toEqual([9, 60]);

    expect(c.template('zh.AmericaVehicleComanche')?.layer).toBe('air');
    const loco = c.locomotors!.get('zh.ComancheLocomotor')!;
    expect([loco.speed, loco.preferredHeight, loco.zAxis, loco.appearance]).toEqual([4, 100, 'surfaceRelativeHeight', 'hover']);
    expect(loco.acceleration).toBeCloseTo(60 / 900, 15);
    expect(c.armors!.get('zh.TankArmor')?.multiplier.armorPiercing).toBe(1);
    // Every weapon reference of every weapon set resolves in the compiled weapon table.
    const missing: string[] = [];
    for (const t of c.templates) for (const s of t.weaponSets ?? []) for (const w of s.weapons) if (!c.weapons!.has(w.ref)) missing.push(`${t.id} -> ${w.ref}`);
    expect(missing).toEqual([]);
  });
});
