// forge.map: one literal test per row of the mapping table (plan 10.2). Expected paths and values are written out; nothing is derived
// from the table under test.
import { describe, expect, it } from 'vitest';
import { attributeOrder, mapChange, parseForgeContext, readShotDelay, weaponSetKey } from '../../src/forge/map';
import type { Mapped } from '../../src/forge/map';
import type { ForgeChange } from '../../src/forge';

const change = (attribute: string, context: string, value: string, iniKey = ''): ForgeChange => ({
  objectName: 'AmericaTankCrusader', attribute, iniKey: iniKey || attribute.charAt(0).toUpperCase() + attribute.slice(1), context, value, defaultValue: null,
});
const mapped = (c: ForgeChange): Mapped => {
  const r = mapChange(c);
  if (!r.ok) throw new Error(`expected a row for ${c.attribute}: ${r.reason}`);
  return r.mapped;
};
const reason = (c: ForgeChange): string => {
  const r = mapChange(c);
  if (r.ok) throw new Error(`expected no row for ${c.attribute}`);
  return r.reason;
};

const WEAPON = 'weapon:CrusaderTankGun:PRIMARY:Conditions=None';
const LOCOMOTOR = 'locomotor:CrusaderLocomotor:SET_NORMAL';

describe('forge.map', () => {
  describe('object rows', () => {
    it.each([
      ['buildCost', '700', 'cost.money', 700],
      ['buildTime', '12.5', 'cost.buildTimeSec', 12.5],
      ['visionRange', '180.5', 'vision.range', 180.5],
      ['shroudClearingRange', '300', 'vision.shroudClearRange', 300],
      ['transportSlotCount', '5', 'transportSlots', 5],
      ['crushableLevel', '2', 'crush.crushableLevel', 2],
      ['powerOutput', '6', 'energy.production', 6],
    ] as const)('%s = %s patches objects %s', (attribute, value, path, expected) => {
      expect(mapped(change(attribute, 'object', value))).toEqual({ target: 'object', patches: [{ path, value: expected }] });
    });

    it('buildCost reads "1500.0" as the integer 1500, the way the INI parser reads %d', () => {
      expect(mapped(change('buildCost', 'object', '1500.0'))).toEqual({ target: 'object', patches: [{ path: 'cost.money', value: 1500 }] });
    });

    it('maxSimultaneousOfType = 2 sets the count and clears the superweapon-rule flag', () => {
      expect(mapped(change('maxSimultaneousOfType', 'object', '2'))).toEqual({
        target: 'object', patches: [{ path: 'maxSimultaneousOfType', value: 2 }, { path: 'maxSimultaneousBySuperweaponRule', value: false }],
      });
    });

    it('maxSimultaneousOfType = DeterminedBySuperweaponRestriction sets the flag and a zero count', () => {
      expect(mapped(change('maxSimultaneousOfType', 'object', 'DeterminedBySuperweaponRestriction'))).toEqual({
        target: 'object', patches: [{ path: 'maxSimultaneousOfType', value: 0 }, { path: 'maxSimultaneousBySuperweaponRule', value: true }],
      });
    });

    it('maxSimultaneousOfType above 65535 is reported, not written', () => {
      expect(reason(change('maxSimultaneousOfType', 'object', '70000'))).toContain('65535');
    });

    it('experienceValue with four tokens sets the whole tuple', () => {
      expect(mapped(change('experienceValue', 'object', '40 40 60 80'))).toEqual({ target: 'object', patches: [{ path: 'experience.value', value: [40, 40, 60, 80] }] });
    });

    it('experienceRequired with four tokens sets the whole tuple', () => {
      expect(mapped(change('experienceRequired', 'object', '0 100 200 400'))).toEqual({ target: 'object', patches: [{ path: 'experience.required', value: [0, 100, 200, 400] }] });
    });

    it('experienceValue as a single number is reported: the game needs one value per veterancy level', () => {
      expect(reason(change('experienceValue', 'object', '40'))).toBe('experienceValue = "40" is not four integers, one per veterancy level');
    });

    it('a number that is not a number is reported with the value', () => {
      expect(reason(change('buildCost', 'object', 'cheap'))).toBe('buildCost = "cheap" is not an integer');
    });

    it('an object row in a body context is refused: the mapping reads buildCost from the Object block only', () => {
      expect(reason(change('buildCost', 'body:ActiveBody:ModuleTag_02', '700'))).toContain('has no engine field in the context');
    });
  });

  describe('body and behaviour rows', () => {
    // The hive and undead bodies have no config descriptor in the engine, so the real applier refuses a patch on them (`no-descriptor`) and with it the whole stack.
    it.each([
      ['HiveStructureBody', 'body.hive'],
      ['UndeadBody', 'body.undead'],
    ])('maxHealth on %s is a reported skip: %s has no editable config', (cls, type) => {
      expect(reason(change('maxHealth', `body:${cls}:ModuleTag_04`, '600'))).toContain(type);
      expect(reason(change('initialHealth', `body:${cls}:ModuleTag_04`, '600'))).toContain(type);
    });

    it('maxHealth in body:ActiveBody:ModuleTag_02 patches that component by key', () => {
      expect(mapped(change('maxHealth', 'body:ActiveBody:ModuleTag_02', '600'))).toEqual({
        target: 'object', patches: [{ path: 'components[key=ModuleTag_02].config.maxHealth', value: 600 }],
      });
    });

    it('initialHealth in body:StructureBody:ModuleTag_10 patches that component by key', () => {
      expect(mapped(change('initialHealth', 'body:StructureBody:ModuleTag_10', '250.5'))).toEqual({
        target: 'object', patches: [{ path: 'components[key=ModuleTag_10].config.initialHealth', value: 250.5 }],
      });
    });

    it('stealthDelay in a StealthUpdate behaviour patches stealthDelayMs', () => {
      expect(mapped(change('stealthDelay', 'behavior:StealthUpdate:ModuleTag_07', '2000'))).toEqual({
        target: 'object', patches: [{ path: 'components[key=ModuleTag_07].config.stealthDelayMs', value: 2000 }],
      });
    });

    it('stealthDelay in any other behaviour class is refused', () => {
      expect(reason(change('stealthDelay', 'behavior:SomethingElseUpdate:ModuleTag_07', '2000'))).toContain('StealthUpdate');
    });

    it('detectionRange in a StealthDetectorUpdate behaviour patches detectionRange', () => {
      expect(mapped(change('detectionRange', 'behavior:StealthDetectorUpdate:ModuleTag_09', '250'))).toEqual({
        target: 'object', patches: [{ path: 'components[key=ModuleTag_09].config.detectionRange', value: 250 }],
      });
    });
  });

  describe('weapon rows', () => {
    const w = (patches: { path: string; value: unknown }[]): Mapped => ({ target: 'weapon', weapon: 'CrusaderTankGun', setKey: '', slot: 'primary', patches } as Mapped);

    it.each([
      ['primaryDamage', '90', 'damage.primary', 90],
      ['primaryDamageRadius', '12.5', 'damage.primaryRadius', 12.5],
      ['attackRange', '175', 'range', 175],
      ['clipSize', '4', 'clipSize', 4],
      ['weaponSpeed', '300', 'projectileSpeed', 300],
      ['scatterRadiusVsInfantry', '20', 'scatter.vsInfantry', 20],
    ] as const)('%s = %s patches weapons %s', (attribute, value, path, expected) => {
      expect(mapped(change(attribute, WEAPON, value))).toEqual(w([{ path, value: expected }]));
    });

    it('delayBetweenShots sets min and max', () => {
      expect(mapped(change('delayBetweenShots', WEAPON, '1500'))).toEqual(w([{ path: 'delayBetweenShotsMs.min', value: 1500 }, { path: 'delayBetweenShotsMs.max', value: 1500 }]));
    });

    it('delayBetweenShots written as Min:a Max:b keeps both ends', () => {
      expect(readShotDelay('Min:100 Max:300')).toEqual({ min: 100, max: 300 });
      expect(readShotDelay('Min:100')).toEqual({ min: 100, max: 100 });
      expect(readShotDelay('abc')).toBeUndefined();
    });

    it('clipReloadTime patches clipReloadMs', () => {
      expect(mapped(change('clipReloadTime', WEAPON, '2000', 'ClipReloadTime'))).toEqual(w([{ path: 'clipReloadMs', value: 2000 }]));
    });

    it('clipReloadTime that came from AutoReloadWhenIdle patches autoReloadWhenIdleMs', () => {
      expect(mapped(change('clipReloadTime', WEAPON, '3000', 'AutoReloadWhenIdle'))).toEqual(w([{ path: 'autoReloadWhenIdleMs', value: 3000 }]));
    });

    it('weaponSpeed that came from LaserSpeed is reported: there is no native field', () => {
      expect(reason(change('weaponSpeed', WEAPON, '300', 'LaserSpeed'))).toContain('LaserSpeed');
    });

    it('damageType goes through the importer name table', () => {
      expect(mapped(change('damageType', WEAPON, 'ARMOR_PIERCING'))).toEqual(w([{ path: 'damage.type', value: 'armorPiercing' }]));
      expect(mapped(change('damageType', WEAPON, 'small_arms'))).toEqual(w([{ path: 'damage.type', value: 'smallArms' }]));
    });

    it('a damageType the table does not list is reported', () => {
      expect(reason(change('damageType', WEAPON, 'LIGHTNING'))).toBe('damageType = "LIGHTNING" is not a damage type');
    });

    it('a weapon row outside a weapon context is refused', () => {
      expect(reason(change('attackRange', 'object', '175'))).toContain('Weapon block');
    });

    it('SECONDARY and TERTIARY slots map to lower case', () => {
      expect(mapped(change('attackRange', 'weapon:CrusaderTankGun:SECONDARY:Conditions=None', '175'))).toMatchObject({ target: 'weapon', slot: 'secondary' });
      expect(mapped(change('attackRange', 'weapon:CrusaderTankGun:TERTIARY:Conditions=None', '175'))).toMatchObject({ target: 'weapon', slot: 'tertiary' });
    });

    it('Conditions=None is the set key ""', () => {
      expect(mapped(change('attackRange', WEAPON, '175'))).toMatchObject({ setKey: '' });
    });

    it('a PLAYER_UPGRADE context patches set key playerUpgrade', () => {
      expect(mapped(change('attackRange', 'weapon:SentryDroneGun:PRIMARY:Conditions=PLAYER_UPGRADE', '175'))).toEqual({
        target: 'weapon', weapon: 'SentryDroneGun', setKey: 'playerUpgrade', slot: 'primary', patches: [{ path: 'range', value: 175 }],
      });
    });

    it('several conditions are mapped one by one, sorted and joined by +', () => {
      expect(weaponSetKey('VETERAN PLAYER_UPGRADE')).toBe('playerUpgrade+veteran');
      expect(weaponSetKey('None')).toBe('');
      expect(weaponSetKey('')).toBe('');
      expect(weaponSetKey('WEAPON_RIDER2')).toBe('weaponRider2');
    });
  });

  describe('locomotor rows', () => {
    it.each([
      ['speed', 'speed'],
      ['speedDamaged', 'speedDamaged'],
      ['turnRate', 'turnRateDegPerSec'],
      ['turnRateDamaged', 'turnRateDamagedDegPerSec'],
      ['acceleration', 'acceleration'],
      ['accelerationDamaged', 'accelerationDamaged'],
      ['braking', 'braking'],
      ['minTurnSpeed', 'minTurnSpeed'],
    ] as const)('%s patches locomotors %s', (attribute, path) => {
      expect(mapped(change(attribute, LOCOMOTOR, '45.5'))).toEqual({
        target: 'locomotor', locomotor: 'CrusaderLocomotor', set: 'normal', patches: [{ path, value: 45.5 }],
      });
    });

    it('SET_NORMAL_UPGRADED maps to the set normalUpgraded', () => {
      expect(mapped(change('speed', 'locomotor:CrusaderLocomotor:SET_NORMAL_UPGRADED', '45'))).toMatchObject({ set: 'normalUpgraded' });
    });

    it('a locomotor condition the table does not list is reported', () => {
      expect(reason(change('speed', 'locomotor:CrusaderLocomotor:SET_MOON', '45'))).toBe('"SET_MOON" is not a locomotor set');
    });
  });

  describe('contexts and attributes without a row', () => {
    it('Forge contexts parse', () => {
      expect(parseForgeContext('object')).toEqual({ kind: 'object' });
      expect(parseForgeContext('body:ActiveBody:ModuleTag_04')).toEqual({ kind: 'body', moduleClass: 'ActiveBody', moduleTag: 'ModuleTag_04' });
      expect(parseForgeContext('weapon:TankGun:PRIMARY:Conditions=PLAYER_UPGRADE Upgrade_Foo')).toEqual({
        kind: 'weapon', name: 'TankGun', slot: 'PRIMARY', conditionsExpr: 'PLAYER_UPGRADE Upgrade_Foo',
      });
      expect(parseForgeContext('weapon:TankGun:PRIMARY:Nope')).toBeNull();
      expect(parseForgeContext('locomotor::SET_NORMAL')).toBeNull();
      expect(parseForgeContext('garbage')).toBeNull();
    });

    it('an unreadable context is reported with the context text', () => {
      expect(reason(change('buildCost', 'garbage', '700'))).toBe('unreadable source context "garbage"');
    });

    it('an empty context (the unit has no attribute row any more) says so', () => {
      expect(reason(change('speed', '', '30'))).toBe('Forge has no speed attribute row for this unit, so there is no source context to place it');
    });

    it.each(['neverHeal', 'alwaysHeal', 'supplyIncomeRate', 'powerRequirement', 'garrisonCapacity', 'superweaponCooldown', 'abilityCooldown',
      'upgradeEffectiveness', 'armorModifiers', 'veterancyBonuses', 'volleySize', 'projectileCollidesWith', 'deathType', 'scanRate'])(
      '%s has no row yet and says so', (attribute) => {
        expect(reason(change(attribute, 'object', '1'))).toBe(`no engine field is mapped for ${attribute} yet`);
      },
    );

    it('rows of one entry are emitted in table order', () => {
      expect(attributeOrder('buildCost')).toBeLessThan(attributeOrder('maxHealth'));
      expect(attributeOrder('primaryDamage')).toBeLessThan(attributeOrder('delayBetweenShots'));
      expect(attributeOrder('delayBetweenShots')).toBeLessThan(attributeOrder('speed'));
      expect(attributeOrder('neverHeal')).toBeGreaterThan(attributeOrder('speed'));
    });
  });
});
