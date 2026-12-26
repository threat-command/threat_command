// The 2050 component types (simComponents2050.ts): `powerUpkeep { draw }`, an integer, negative for a unit that supplies power; `lattice` and `heraldField` (Null Directive's Defensive and Aggressive modes), `coverShield` (the Phalanx).
import { describe, expect, it } from 'vitest';
import { COMPONENT_CONFIG_DESCRIPTORS_U2050, SIM_COMPONENT_TYPES_U2050, isSimComponentTypeU2050, validateComponentConfigU2050 } from '../src/sim';
import { validateComponentConfigV2 } from '../src/simComponentsV2';

describe('powerUpkeep', () => {
  it('is a 2050 component type and has a descriptor', () => {
    expect([...SIM_COMPONENT_TYPES_U2050]).toEqual(['powerUpkeep', 'lattice', 'heraldField', 'coverShield', 'power.blackout', 'jetPack', 'heat', 'wreck', 'wreckOnDeath', 'scrapGather', 'scrapKits', 'aura', 'tap', 'scorchField', 'wreckTow', 'scrapSweep', 'wreckCover', 'ai.flyingHarvester', 'eatWreck', 'pierce', 'chain', 'brace', 'plow', 'shield', 'overwatch', 'blink', 'override', 'recall', 'projector', 'perch', 'meshReload', 'lineRun', 'loiter', 'exchange', 'crushBlade', 'holdToClaim', 'upgrade.baseShield', 'shieldBreaker', 'tether', 'ramCharge', 'unpack', 'pack', 'flashover', 'silence', 'garrisonSurvive', 'latch', 'launchPassenger', 'resurrect', 'power.lineSpawn', 'bore', 'contagion', 'slowField', 'power.dropSite', 'power.recallUnits', 'visionHook', 'power.heatSet', 'power.thermalPurge', 'chargeRider', 'power.scrapRepair', 'ghost', 'power.nullCard', 'hardLight', 'escortLaser', 'interceptorDefense', 'aaPointDefense', 'dropCover', 'upgrade.ablativeLayer', 'domeShield', 'power.strikeCorridor', 'strikeRun', 'power.totalNetwork', 'power.standFast', 'standFast', 'objective', 'strikeSight', 'poweredWeaponMode', 'weaponMode', 'crowd', 'infantryPass', 'frontShield', 'drillFeed', 'auditMark', 'heatDraw', 'kilnFire', 'upgrade.speed', 'unbroken', 'mobilise', 'power.unbroken', 'power.totalMobilisation', 'finalNotice', 'power.finalNotice', 'lienDrain', 'wreckRepair', 'wreckGuise', 'mirage', 'campSnare', 'tickRestock', 'scrapPrice', 'power.scrapDetonation', 'power.turncoat']);
    expect(isSimComponentTypeU2050('powerUpkeep')).toBe(true);
    expect(isSimComponentTypeU2050('upgrade.powerPlant')).toBe(false);
    expect(Object.keys(COMPONENT_CONFIG_DESCRIPTORS_U2050)).toEqual(['powerUpkeep', 'lattice', 'heraldField', 'coverShield', 'power.blackout', 'jetPack', 'heat', 'wreck', 'wreckOnDeath', 'scrapGather', 'scrapKits', 'tap', 'scorchField', 'wreckTow', 'scrapSweep', 'wreckCover', 'aura', 'ai.flyingHarvester', 'pierce', 'chain', 'brace', 'plow', 'shield', 'overwatch', 'blink', 'override', 'holdToClaim', 'recall', 'tether', 'perch', 'meshReload', 'crushBlade', 'ramCharge', 'exchange', 'loiter', 'projector', 'unpack', 'pack', 'lineRun', 'upgrade.baseShield', 'shieldBreaker', 'flashover', 'auditMark', 'frontShield', 'drillFeed', 'silence', 'garrisonSurvive', 'latch', 'launchPassenger', 'power.thermalPurge', 'chargeRider', 'power.heatSet', 'eatWreck', 'resurrect', 'bore', 'visionHook', 'power.lineSpawn', 'slowField', 'contagion', 'power.dropSite', 'power.recallUnits', 'power.scrapRepair', 'ghost', 'power.nullCard', 'hardLight', 'escortLaser', 'interceptorDefense', 'aaPointDefense', 'dropCover', 'upgrade.ablativeLayer', 'domeShield', 'power.strikeCorridor', 'strikeRun', 'power.totalNetwork', 'power.standFast', 'standFast', 'objective', 'strikeSight', 'poweredWeaponMode', 'infantryPass', 'weaponMode', 'crowd', 'heatDraw', 'kilnFire', 'upgrade.speed', 'unbroken', 'wreckRepair', 'wreckGuise', 'mirage', 'campSnare', 'tickRestock', 'scrapPrice', 'power.scrapDetonation', 'power.turncoat', 'mobilise', 'power.unbroken', 'power.totalMobilisation', 'finalNotice', 'power.finalNotice', 'lienDrain']);
  });

  it('a heat exchange (Kiln Overdrive) needs a positive heatPerSecond and a toggle', () => {
    const furnace = { source: 'heat', periodSeconds: 1, rate: 12, heatPerSecond: 5, specialPower: 'u2050.Ability_FusionFurnaceOverdrive', limit: 3, requiresUpgrade: 'u2050.Upgrade_Overdrive' };
    expect(validateComponentConfigU2050('exchange', furnace)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('exchange', { ...furnace, heatPerSecond: 0 }).ok).toBe(false);
    const { heatPerSecond: _h, ...noHeat } = furnace;
    expect(validateComponentConfigU2050('exchange', noHeat).ok).toBe(false);
    expect(validateComponentConfigU2050('exchange', { ...furnace, specialPower: null }).ok).toBe(false); // a heat exchange is never automatic
    expect(validateComponentConfigU2050('exchange', { ...furnace, source: 'steam' }).ok).toBe(false);
  });

  it('exchange takes an optional limit and upgrade lock, only with a toggle (X0)', () => {
    const pad = { source: 'power', periodSeconds: 10, rate: 10 };
    const yard = { source: 'scrap', periodSeconds: 1, rate: 0.3, reserve: 300, perSecond: 10, specialPower: 'u2050.Ability_ChopShopSellScrap' };
    expect(validateComponentConfigU2050('exchange', pad)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('exchange', { ...yard, limit: 3, requiresUpgrade: 'u2050.Upgrade_X' })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('exchange', { ...pad, specialPower: 'u2050.Ability_X', limit: 1 })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('exchange', { ...yard, limit: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('exchange', { ...yard, limit: 1.5 }).ok).toBe(false);
    expect(validateComponentConfigU2050('exchange', { ...pad, limit: 2 }).ok).toBe(false); // an automatic source has no toggle to limit
    expect(validateComponentConfigU2050('exchange', { ...pad, requiresUpgrade: 'u2050.Upgrade_X' }).ok).toBe(false);
  });

  it('Thermal Purge requires a power and its blast weapon', () => {
    const config = { specialPower: 'u2050.Ability_BrandThermalPurge', weapon: 'u2050.Weapon_BrandThermalPurgeBlast' };
    expect(validateComponentConfigU2050('power.thermalPurge', config)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('power.thermalPurge', { specialPower: config.specialPower }).ok).toBe(false);
    expect(validateComponentConfigU2050('power.thermalPurge', { ...config, specialPower: null }).ok).toBe(false);
  });

  it('scorchField takes a weapon id and an upgrade id, and nothing else', () => {
    expect(validateComponentConfigU2050('scorchField', { weapon: 'u2050.Weapon_ScorchBurn', requiresUpgrade: 'u2050.Upgrade_ModeDefensive' })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('scorchField', { weapon: 'u2050.Weapon_ScorchBurn' }).ok).toBe(false);
    expect(validateComponentConfigU2050('scorchField', { weapon: 3, requiresUpgrade: 'x' }).ok).toBe(false);
  });

  it('aura names exactly one of a weapon condition and an object status (FI-6b-6), the status must be a known one, and only a Mesh aura may name a reach factor', () => {
    expect(validateComponentConfigU2050('aura', { condition: 'mesh', radius: 150 })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('aura', { condition: 'mesh', radius: 150, reachFactor: 'mesh.reach.stratos' })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('aura', { status: 'faraday', radius: 150, affectKinds: ['vehicle'] })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('aura', { radius: 150 }).ok).toBe(false);
    expect(validateComponentConfigU2050('aura', { condition: 'mesh', status: 'faraday', radius: 150 }).ok).toBe(false);
    expect(validateComponentConfigU2050('aura', { status: 'noSuchStatus', radius: 150 }).ok).toBe(false);
    expect(validateComponentConfigU2050('aura', { condition: 'mesh', radius: 150, reachFactor: '' }).ok).toBe(false);
    expect(validateComponentConfigU2050('aura', { condition: 'jammed', radius: 150, reachFactor: 'mesh.reach.stratos' }).ok).toBe(false);
    expect(validateComponentConfigU2050('aura', { status: 'faraday', radius: 150, reachFactor: 'mesh.reach.stratos' }).ok).toBe(false);
  });

  it('takes an integer draw, positive, zero or negative, and nothing else', () => {
    for (const draw of [2, 0, -8]) expect(validateComponentConfigU2050('powerUpkeep', { draw })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('powerUpkeep', { draw: 1.5 }).ok).toBe(false);
    expect(validateComponentConfigU2050('powerUpkeep', { draw: '2' }).ok).toBe(false);
    expect(validateComponentConfigU2050('powerUpkeep', {}).ok).toBe(false);
    expect(validateComponentConfigU2050('powerUpkeep', { draw: 2, extra: 1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('powerUpkeep', [2]).ok).toBe(false);
    expect(validateComponentConfigU2050('bridge', { draw: 2 }).ok).toBe(false);
  });

  it('power.blackout takes a whole number of seconds of at least 1, a nullable power and categories of kinds and components, and nothing else', () => {
    const ok = { specialPower: null, startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 5, categories: [{ id: 'defences', anyKind: ['fsBaseDefense'], anyComponent: [] }] };
    expect(validateComponentConfigU2050('power.blackout', ok)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('power.blackout', { ...ok, specialPower: 'u2050.Power_Blackout', categories: [] }).ok).toBe(true);
    for (const seconds of [0, 2.5, -1]) expect(validateComponentConfigU2050('power.blackout', { ...ok, seconds }).ok, String(seconds)).toBe(false);
    expect(validateComponentConfigU2050('power.blackout', { ...ok, extra: 1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('power.blackout', { ...ok, categories: [{ id: 'x', anyKind: [] }] }).ok).toBe(false);
    const { seconds: _s, ...noSeconds } = ok;
    expect(validateComponentConfigU2050('power.blackout', noSeconds).ok).toBe(false);
  });

  it('jetPack takes positive times, speeds and distances, a nullable power, and nothing else', () => {
    const ok = { specialPower: 'u2050.Ability_NomadJetPack', liftSeconds: 1, cruiseHeight: 80, cruiseSpeed: 240, climbRate: 120, descentStart: 120, descentSeconds: 1, landingSearchRadius: 150 };
    expect(validateComponentConfigU2050('jetPack', ok)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('jetPack', { ...ok, specialPower: null }).ok).toBe(true);
    expect(validateComponentConfigU2050('jetPack', { ...ok, descentStart: 0 }).ok).toBe(true);
    for (const f of ['liftSeconds', 'cruiseHeight', 'cruiseSpeed', 'climbRate', 'descentSeconds', 'landingSearchRadius']) expect(validateComponentConfigU2050('jetPack', { ...ok, [f]: 0 }).ok, f).toBe(false);
    expect(validateComponentConfigU2050('jetPack', { ...ok, descentStart: -1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('jetPack', { ...ok, extra: 1 }).ok).toBe(false);
    const { cruiseSpeed: _c, ...noSpeed } = ok;
    expect(validateComponentConfigU2050('jetPack', noSpeed).ok).toBe(false);
  });

  it('the scrap components take their own numbers and nothing else', () => {
    const wreck = { lifetimeSeconds: 180, lifetimeSpanSeconds: 60, breakFraction: 0.25 };
    expect(validateComponentConfigU2050('wreck', wreck)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('wreck', { ...wreck, lifetimeSeconds: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('wreck', { ...wreck, breakFraction: 1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('wreck', { ...wreck, extra: 1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('wreck', { ...wreck, startScrap: 60 }).ok).toBe(true);
    expect(validateComponentConfigU2050('wreck', { ...wreck, startScrap: -1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('wreckOnDeath', { wreck: 'u2050.Wreck', scrapFraction: 0.25 }).ok).toBe(true);
    expect(validateComponentConfigU2050('wreckOnDeath', { wreck: '', scrapFraction: 0.25 }).ok).toBe(false);
    const gather = { reach: 22, perSecond: 12, autoRadius: 350, moneyPerScrap: 0.5 };
    expect(validateComponentConfigU2050('scrapGather', gather).ok).toBe(true);
    expect(validateComponentConfigU2050('scrapGather', { ...gather, perSecond: 0.5 }).ok).toBe(false);
    expect(validateComponentConfigU2050('scrapKits', { kits: [{ upgrade: 'u2050.Upgrade_KitHe', scrap: 60 }], fitAt: ['u2050.ChopShop'], fitRange: 150 }).ok).toBe(true);
    expect(validateComponentConfigU2050('scrapKits', { kits: [{ upgrade: 'u2050.Upgrade_KitHe', scrap: 0 }], fitAt: ['u2050.ChopShop'], fitRange: 150 }).ok).toBe(false);
    expect(validateComponentConfigU2050('scrapKits', { kits: [{ upgrade: 'u2050.Upgrade_KitHe', scrap: 60 }], fitAt: ['u2050.ChopShop'], fitRange: 0 }).ok).toBe(false);
  });

  it('heat takes a positive cap and shot, rising tier fractions inside the cap, and nothing else', () => {
    const ok = { cap: 100, perShot: 12, coolPerSecond: 10, coolDelaySeconds: 1, resumeFraction: 0.5, tiers: [0.25, 0.5, 0.75], burnPerSecond: 12, splashRadius: 60, splashShare: 0.25, crowdStep: 0.15, coolantUpgrade: 'u2050.Upgrade_Coolant', coolantFactor: 0.5, heatSinkUpgrade: 'u2050.Upgrade_HeatSinks', heatSinkCap: 0.25, coolUpgrade: '' };
    expect(validateComponentConfigU2050('heat', ok)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('heat', { ...ok, tiers: [] }).ok).toBe(true);
    for (const f of ['cap', 'perShot']) expect(validateComponentConfigU2050('heat', { ...ok, [f]: 0 }).ok, f).toBe(false);
    expect(validateComponentConfigU2050('heat', { ...ok, resumeFraction: 1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('heat', { ...ok, coolantFactor: 1.5 }).ok).toBe(false);
    expect(validateComponentConfigU2050('heat', { ...ok, tiers: [0.5, 0.25] }).ok).toBe(false);
    expect(validateComponentConfigU2050('heat', { ...ok, tiers: [0.5, 1] }).ok).toBe(false);
    expect(validateComponentConfigU2050('heat', { ...ok, burnPerSecond: -1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('heat', { ...ok, extra: 1 }).ok).toBe(false);
    const { cap: _c, ...noCap } = ok;
    expect(validateComponentConfigU2050('heat', noCap).ok).toBe(false);
  });

  it('lattice takes a positive range and the grant it needs', () => {
    const ok = { range: 200, requiresUpgrade: 'u2050.Upgrade_ModeDefensive' };
    expect(validateComponentConfigU2050('lattice', ok)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('lattice', { ...ok, range: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('lattice', { range: 200 }).ok).toBe(false);
    expect(validateComponentConfigU2050('lattice', { ...ok, extra: 1 }).ok).toBe(false);
  });

  it('heraldField takes a positive range and a whole number of scan ticks of at least 1', () => {
    expect(validateComponentConfigU2050('heraldField', { range: 250, scanTicks: 15 })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('heraldField', { range: -1, scanTicks: 15 }).ok).toBe(false);
    expect(validateComponentConfigU2050('heraldField', { range: 250, scanTicks: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('heraldField', { range: 250, scanTicks: 1.5 }).ok).toBe(false);
    expect(validateComponentConfigU2050('heraldField', { range: 250 }).ok).toBe(false);
  });

  it('coverShield takes a positive radius and an arc above 0 and at most 360 degrees', () => {
    expect(validateComponentConfigU2050('coverShield', { radius: 40, arcDegrees: 90 })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('coverShield', { radius: 40, arcDegrees: 360 }).ok).toBe(true);
    expect(validateComponentConfigU2050('coverShield', { radius: 0, arcDegrees: 90 }).ok).toBe(false);
    expect(validateComponentConfigU2050('coverShield', { radius: 40, arcDegrees: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('coverShield', { radius: 40, arcDegrees: 361 }).ok).toBe(false);
    expect(validateComponentConfigU2050('coverShield', { radius: 40 }).ok).toBe(false);
  });
  it('upgrade.baseShield takes the upgrade-mux fields and a positive radius, and nothing else', () => {
    const ok = { triggeredBy: ['u2050.Upgrade_BaseStealth'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, radius: 400 };
    expect(validateComponentConfigU2050('upgrade.baseShield', ok)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('upgrade.baseShield', { ...ok, radius: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('upgrade.baseShield', { triggeredBy: ok.triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false }).ok).toBe(false);
    expect(validateComponentConfigU2050('upgrade.baseShield', { ...ok, extra: 1 }).ok).toBe(false);
  });

  it('a powered weapon mode needs a positive integer surcharge and a weapon-set flag', () => {
    const config = { specialPower: 'u2050.Ability_SpindleHighDraw', extraDraw: 2, weaponSetCondition: 'highDraw' };
    expect(validateComponentConfigU2050('poweredWeaponMode', config).ok).toBe(true);
    expect(validateComponentConfigU2050('poweredWeaponMode', { ...config, extraDraw: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('poweredWeaponMode', { ...config, extraDraw: 1.5 }).ok).toBe(false);
    expect(validateComponentConfigU2050('poweredWeaponMode', { ...config, weaponSetCondition: '' }).ok).toBe(false);
  });

  it('a weapon mode needs a weapon-set flag and nothing else', () => {
    const config = { specialPower: 'u2050.Ability_ThresherFlakMode', weaponSetCondition: 'flakAir' };
    expect(validateComponentConfigU2050('weaponMode', config).ok).toBe(true);
    expect(validateComponentConfigU2050('weaponMode', { ...config, weaponSetCondition: '' }).ok).toBe(false);
    expect(validateComponentConfigU2050('weaponMode', { ...config, extraDraw: 2 }).ok).toBe(false);
  });

  it('strikeSight takes a positive radius, and nothing else', () => {
    expect(validateComponentConfigU2050('strikeSight', { radius: 150 })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('strikeSight', { radius: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('strikeSight', {}).ok).toBe(false);
    expect(validateComponentConfigU2050('strikeSight', { radius: 150, extra: 1 }).ok).toBe(false);
  });

  it('shieldBreaker takes a scope of area or all, and nothing else', () => {
    expect(validateComponentConfigU2050('shieldBreaker', { scope: 'area' })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('shieldBreaker', { scope: 'all' })).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('shieldBreaker', { scope: 'map' }).ok).toBe(false);
    expect(validateComponentConfigU2050('shieldBreaker', {}).ok).toBe(false);
    expect(validateComponentConfigU2050('shieldBreaker', { scope: 'all', extra: 1 }).ok).toBe(false);
  });
});

describe('power.scrapRepair (FI-7 R1)', () => {
  const ok = { specialPower: 'x', startsPaused: false, scriptedSpecialPowerOnly: false, radius: 150, durationSeconds: 5, healFractionPerSecond: 0.2, healthPerScrap: 10, minScrap: 50, kind: 'vehicle' };
  it('takes its fields and refuses a bad number or a missing one', () => {
    expect(validateComponentConfigU2050('power.scrapRepair', ok)).toEqual({ ok: true, errors: [] });
    expect(validateComponentConfigU2050('power.scrapRepair', { ...ok, healthPerScrap: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('power.scrapRepair', { ...ok, minScrap: -1 }).ok).toBe(false);
    expect(validateComponentConfigU2050('power.scrapRepair', { ...ok, kind: '' }).ok).toBe(false);
    expect(validateComponentConfigU2050('power.scrapRepair', { ...ok, radius: 0 }).ok).toBe(false);
    expect(validateComponentConfigU2050('power.scrapRepair', { ...ok, extra: 1 }).ok).toBe(false);
  });
});

describe('Kiln generals K0: heat fields and the new component configs', () => {
  const heat = { cap: 100, perShot: 10, coolPerSecond: 5, coolDelaySeconds: 2, resumeFraction: 0.5, tiers: [0.5], burnPerSecond: 10, splashRadius: 50, splashShare: 0.5, crowdStep: 0.1, coolantUpgrade: '', coolantFactor: 0.5, heatSinkUpgrade: '', heatSinkCap: 0.2, coolUpgrade: '' };
  const v = validateComponentConfigU2050;

  it('heat takes optional startFactor, armourAtCap and deployedArmourAtCap, and refuses bad values', () => {
    expect(v('heat', { ...heat, startFactor: 'heat.start', armourAtCap: 0.2, deployedArmourAtCap: 0.3 })).toEqual({ ok: true, errors: [] });
    expect(v('heat', heat).ok).toBe(true);
    expect(v('heat', { ...heat, startFactor: '' }).ok).toBe(false);
    expect(v('heat', { ...heat, startFactor: 3 }).ok).toBe(false);
    for (const f of ['armourAtCap', 'deployedArmourAtCap']) {
      expect(v('heat', { ...heat, [f]: 0 }).ok, f).toBe(true);
      expect(v('heat', { ...heat, [f]: 1.5 }).ok, f).toBe(false);
      expect(v('heat', { ...heat, [f]: -0.1 }).ok, f).toBe(false);
      expect(v('heat', { ...heat, [f]: '0.2' }).ok, f).toBe(false);
    }
  });

  it('heatDraw needs a positive perSecond and radius', () => {
    expect(v('heatDraw', { perSecond: 6, radius: 120 })).toEqual({ ok: true, errors: [] });
    expect(v('heatDraw', { perSecond: 0, radius: 120 }).ok).toBe(false);
    expect(v('heatDraw', { perSecond: 6, radius: -1 }).ok).toBe(false);
    expect(v('heatDraw', { perSecond: 6 }).ok).toBe(false);
  });

  it('kilnFire names optional factors, non-empty', () => {
    expect(v('kilnFire', {})).toEqual({ ok: true, errors: [] });
    expect(v('kilnFire', { durationFactor: 'fire.duration', radiusFactor: 'fire.radius', friendlyHeatFactor: 'fire.friendlyHeat' }).ok).toBe(true);
    expect(v('kilnFire', { durationFactor: '' }).ok).toBe(false);
    expect(v('kilnFire', { radiusFactor: 2 }).ok).toBe(false);
    expect(v('kilnFire', { other: 1 }).ok).toBe(false);
  });

  it('Fray contracts: each new config validates and a bad radius, count or price is refused', () => {
    const power = { specialPower: 'SPECIAL_X', startsPaused: false, scriptedSpecialPowerOnly: false };
    const good: Record<string, Record<string, unknown>> = {
      wreckRepair: { radius: 30, healPercent: 2, scrapPerSecond: 10 },
      wreckGuise: { template: 'u2050.Wreck' },
      mirage: { radius: 150, scanTicks: 15, quietSeconds: 3, maxSpeedPercent: 40, radiusFactor: 'mirage.radius' },
      campSnare: { template: 'u2050.SnarePostFree', requiresUpgrade: 'u2050.Upgrade_GeneralGhostCell', offset: 40 },
      tickRestock: { template: 'u2050.Tick', seconds: 20, max: 3, intervalFactor: 'tick.restock' },
      scrapPrice: { scrap: 500 },
      'power.scrapDetonation': { ...power, radius: 250, damage: 150, damageRadius: 50 },
      'power.turncoat': { ...power, radius: 200, count: 6, healthFraction: 1 / 3 },
    };
    for (const [type, cfg] of Object.entries(good)) expect([type, v(type, cfg)]).toEqual([type, { ok: true, errors: [] }]);
    const bad: [string, Record<string, unknown>][] = [
      ['wreckRepair', { radius: -1 }], ['wreckRepair', { healPercent: 0 }], ['wreckRepair', { healPercent: 101 }], ['wreckRepair', { scrapPerSecond: -5 }],
      ['wreckGuise', { template: '' }],
      ['mirage', { radius: -150 }], ['mirage', { scanTicks: 0 }], ['mirage', { scanTicks: 1.5 }], ['mirage', { quietSeconds: 0 }], ['mirage', { maxSpeedPercent: 0 }], ['mirage', { radiusFactor: '' }],
      ['campSnare', { template: '' }], ['campSnare', { requiresUpgrade: '' }], ['campSnare', { offset: -1 }],
      ['tickRestock', { seconds: -20 }], ['tickRestock', { max: 0 }], ['tickRestock', { template: '' }], ['tickRestock', { intervalFactor: '' }],
      ['scrapPrice', { scrap: -500 }], ['scrapPrice', { scrap: 0 }], ['scrapPrice', { scrap: 12.5 }],
      ['power.scrapDetonation', { radius: -250 }], ['power.scrapDetonation', { damage: 0 }], ['power.scrapDetonation', { damageRadius: -1 }],
      ['power.turncoat', { radius: 0 }], ['power.turncoat', { count: -6 }], ['power.turncoat', { count: 0 }], ['power.turncoat', { healthFraction: 0 }], ['power.turncoat', { healthFraction: 1.5 }],
    ];
    for (const [type, patch] of bad) expect([type, patch, v(type, { ...good[type], ...patch }).ok]).toEqual([type, patch, false]);
    expect(v('mirage', { radius: 150, scanTicks: 15, quietSeconds: 3, maxSpeedPercent: 40 }).ok).toBe(true);
    expect(v('scrapPrice', {}).ok).toBe(false);
  });

  it('strikeCorridor maxCount raises the cap on count and defaults to 8', () => {
    const sc = { specialPower: 'SPECIAL_X', startsPaused: false, scriptedSpecialPowerOnly: false, template: 'u2050.LocustGnat', stepTicks: 0, spacing: 20, minLength: 100, maxLength: 600 };
    expect(v('power.strikeCorridor', { ...sc, count: 8 }).ok).toBe(true);
    expect(v('power.strikeCorridor', { ...sc, count: 10 }).ok).toBe(false);
    expect(v('power.strikeCorridor', { ...sc, count: 10, maxCount: 12 }).ok).toBe(true);
    expect(v('power.strikeCorridor', { ...sc, count: 13, maxCount: 12 }).ok).toBe(false);
    expect(v('power.strikeCorridor', { ...sc, count: 4, maxCount: 0 }).ok).toBe(false);
    expect(v('power.strikeCorridor', { ...sc, count: 4, maxCount: -3 }).ok).toBe(false);
  });

  it('upgrade.speed takes a factor above 0 beside the upgrade trigger fields', () => {
    const mux = { triggeredBy: ['u2050.Upgrade_GeneralIronclad'], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false };
    expect(v('upgrade.speed', { ...mux, factor: 0.9 }).ok).toBe(true);
    expect(v('upgrade.speed', { ...mux, factor: 0 }).ok).toBe(false);
    expect(v('upgrade.speed', { ...mux, factor: -1 }).ok).toBe(false);
    expect(v('upgrade.speed', mux).ok).toBe(false);
  });

  it('unbroken is a marker with no settings; mobilise names a template', () => {
    expect(v('unbroken', {})).toEqual({ ok: true, errors: [] });
    expect(v('unbroken', { x: 1 }).ok).toBe(false);
    expect(v('mobilise', { template: 'u2050.Levy' })).toEqual({ ok: true, errors: [] });
    expect(v('mobilise', { template: '' }).ok).toBe(false);
    expect(v('mobilise', {}).ok).toBe(false);
  });

  it('the two capstone powers need positive seconds', () => {
    const power = { specialPower: 'u2050.SpecialPower_Unbroken', startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 20 };
    for (const type of ['power.unbroken', 'power.totalMobilisation']) {
      expect(v(type, power), type).toEqual({ ok: true, errors: [] });
      expect(v(type, { ...power, specialPower: null }).ok, type).toBe(true);
      expect(v(type, { ...power, seconds: 0 }).ok, type).toBe(false);
      expect(v(type, { ...power, seconds: -5 }).ok, type).toBe(false);
      const { seconds: _s, ...noSeconds } = power;
      expect(v(type, noSeconds).ok, type).toBe(false);
    }
  });
});

describe('Null Directive generals N0: capstone and Lien configs', () => {
  const v = validateComponentConfigU2050;
  const card = { specialPower: 'P', startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 20, offlineSeconds: 0 };

  it('power.nullCard takes printSurge and foreclosure; foreclosure needs percentPerSecond, the others refuse it', () => {
    expect(v('power.nullCard', { ...card, effect: 'printSurge' })).toEqual({ ok: true, errors: [] });
    expect(v('power.nullCard', { ...card, effect: 'foreclosure', seconds: 30, percentPerSecond: 3 })).toEqual({ ok: true, errors: [] });
    expect(v('power.nullCard', { ...card, effect: 'leanDraw' }).ok).toBe(true);
    expect(v('power.nullCard', { ...card, effect: 'foreclosure', seconds: 30 }).ok).toBe(false);
    for (const bad of [0, -1, 101, Number.NaN]) expect(v('power.nullCard', { ...card, effect: 'foreclosure', percentPerSecond: bad }).ok, String(bad)).toBe(false);
    expect(v('power.nullCard', { ...card, effect: 'printSurge', percentPerSecond: 3 }).ok).toBe(false);
    expect(v('power.nullCard', { ...card, effect: 'leanDraw', percentPerSecond: 3 }).ok).toBe(false);
    expect(v('power.nullCard', { ...card, effect: 'printSurge', offlineSeconds: 5 }).ok).toBe(false);
    expect(v('power.nullCard', { ...card, effect: 'blackout' }).ok).toBe(false);
  });

  it('power.finalNotice needs a whole number of seconds of at least 1', () => {
    const power = { specialPower: 'P', startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 15 };
    expect(v('power.finalNotice', power)).toEqual({ ok: true, errors: [] });
    for (const bad of [0, 1.5, -3]) expect(v('power.finalNotice', { ...power, seconds: bad }).ok, String(bad)).toBe(false);
    const { seconds: _s, ...noSeconds } = power;
    expect(v('power.finalNotice', noSeconds).ok).toBe(false);
  });

  it('finalNotice is an empty config and refuses a stray field', () => {
    expect(v('finalNotice', {})).toEqual({ ok: true, errors: [] });
    expect(v('finalNotice', { seconds: 15 }).ok).toBe(false);
  });

  it('lienDrain needs an integer drain of at least 1 and positive seconds', () => {
    expect(v('lienDrain', { drain: 3, seconds: 2 })).toEqual({ ok: true, errors: [] });
    for (const bad of [0, 1.5, -1]) expect(v('lienDrain', { drain: bad, seconds: 2 }).ok, `drain ${bad}`).toBe(false);
    for (const bad of [0, -1]) expect(v('lienDrain', { drain: 3, seconds: bad }).ok, `seconds ${bad}`).toBe(false);
    expect(v('lienDrain', { drain: 3 }).ok).toBe(false);
  });

  it('production takes an optional printSurge flag and refuses a non-boolean', () => {
    const production = { maxQueueEntries: 5, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] };
    expect(validateComponentConfigV2('production', production).ok).toBe(true);
    expect(validateComponentConfigV2('production', { ...production, printSurge: true }).ok).toBe(true);
    expect(validateComponentConfigV2('production', { ...production, printSurge: 1 }).ok).toBe(false);
  });
});
