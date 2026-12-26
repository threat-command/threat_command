// Owner: WP-B (Milestone 6). The air and weapons work package's additions to `fixture:skirmish`: a Raptor-like runway jet with numbers chosen so the
// sortie is easy to compute by hand, a pad helicopter, an airfield whose command set trains them, flares and a missile for the countermeasure tests,
// an anti-air launcher, the Gattling and the weapon-command units. Ids start `fxb.`. Applied by skirmishEngine.ts after `fixture:skirmish`; it only adds.
// Plan: docs/plans/milestone-6.md section 12 (WP-B). Every value is a literal (units in the comments), none comes from Zero Hour.
//
//   fxb.JetLoco   wings, 180/s (6 per tick), minimum speed 60/s (2), braking 10/s^2 (as the Raptor's), turn 120 deg/s, lift 135/s^2, preferred height 60, circling radius 90,
//                 Apply2DFrictionWhenAirborne (every Zero Hour air locomotor has it: the ground friction then keeps a banking aircraft on its heading)
//   fxb.TaxiLoco  treads on the ground, 60/s (2 per tick), turn 180 deg/s
//   fxb.Raptor    160 hp, four AA/ground missiles per clip (5 ticks apart, 40 damage, range 200), reloads only at an airfield (RETURN_TO_BASE)
//   fxb.Airfield  fx.Airfield (2 x 2 slots, two runways, a helicopter pad, 10 hp/s) with its own command set

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];
type Weapon = NonNullable<RulesetInput['weapons']>[number];

const ARMOR = 'fx.BaseArmor';
const unitBody = (hp: number) => ({ key: 'body', type: 'body.active', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const structureBody = (hp: number) => ({ key: 'body', type: 'body.structure', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const common = { autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const aiCfg = (extra: Record<string, unknown> = {}) => ({ ...common, ...extra });
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });

/** `ai.jet` config of a runway jet (`runway` true) or a helicopter (false). */
export const jetConfig = (runway: boolean, over: Record<string, unknown> = {}) => aiCfg({
  outOfAmmoDamagePerSecondPercent: 0, needsRunway: runway, keepsParkingSpaceWhenAirborne: runway, takeoffDistForMaxLiftPercent: 0, takeoffPauseMs: runway ? 500 : 0,
  minHeight: 5, parkingOffset: 0, sneakyOffsetWhenAttacking: 0, attackLocomotorType: 'normal', attackLocomotorPersistMs: 0, attackersMissPersistMs: 0,
  returnForAmmoLocomotorType: 'normal', returnToBaseIdleMs: 0, ...over,
});

const aircraft = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 12, minorRadius: 10, height: 6 },
  vision: { range: 300, shroudClearRange: 300, revealToAllRange: 0 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  cost: { money: 1000, buildTimeSec: 12, refund: 0 },
  buildable: 'yes',
  buildCompletion: 'appearsAtRallyPoint',
  prerequisites: [{ anyOfObjects: ['fxb.Airfield'] }],
  ...extra,
  kinds: ['selectable', 'vehicle', 'aircraft', 'canAttack', ...(extra.kinds ?? [])],
  components: [unitBody(hp), ...(extra.components ?? []), physics, die],
});

/** `fx.Airfield` under another id and command set, so the extra units can be trained at it without touching the base set. */
function airfield(base: Obj | undefined): Obj {
  if (base === undefined) throw new Error('fixture:skirmish has no fx.Airfield');
  // The base fixture's wait points sit on the runway line; real airfields keep them beside the runway start. Here the two aircraft of a runway wait at
  // (-60, -40) and (-60, -48) (runway 0) or (-60, 40) and (-60, 48) (runway 1), one behind the other, 10 and 18 from the start point.
  const prep = [[-60, -40], [-60, -48], [-60, 40], [-60, 48]] as const;
  const components = (base.components ?? []).map((c) => {
    if (c.type !== 'parkingPlace') return c;
    const cfg = c.config as { slots: { hangar: unknown; parking: unknown; prep: unknown; runway: number }[] };
    return { ...c, config: { ...cfg, slots: cfg.slots.map((s, i) => ({ ...s, prep: { x: (prep[i] as readonly [number, number])[0], y: (prep[i] as readonly [number, number])[1], z: 0 } })) } };
  });
  return { ...base, id: 'fxb.Airfield', kinds: [...(base.kinds ?? []), 'fsAirfield'], commandSet: 'fxb.AirfieldSet', components };
}

const dummyTarget = (id: string, hp: number): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 18, minorRadius: 12, height: 12 },
  vision: { range: 100 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  kinds: ['selectable', 'vehicle'],
  components: [unitBody(hp), physics, die],
});

/** Effect markers: what each air-death phase leaves behind. */
const MARKS = ['GroundDeath', 'Initial', 'Secondary', 'HitGround', 'Final', 'Blade'] as const;

/** An aircraft whose only death is `slow` (no `death.destroy` beside it: the slow death destroys it itself). */
function doomed(id: string, locomotors: [string, string], ai: Record<string, unknown>, slow: { key: string; type: string; config: Record<string, unknown> }): Obj {
  const base = aircraft(id, 100, {
    locomotorSets: [{ set: 'normal', refs: [locomotors[0]] }, { set: 'taxiing', refs: [locomotors[1]] }],
    weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
    components: [{ key: 'ai', type: 'ai.jet', config: ai }, slow],
    prerequisites: [],
  });
  return { ...base, components: (base.components ?? []).filter((c) => c.key !== 'die') };
}

const markStep = (mark: string) => ({
  kind: 'createObject' as const, objects: [`fxb.Mark${mark}`], count: 1, disposition: ['likeExisting'], dispositionIntensity: 0, offset: { x: 0, y: 0, z: 0 },
  minHealthPercent: 100, maxHealthPercent: 100, minLifetimeMs: 0, maxLifetimeMs: 0, containInsideSourceObject: false, inheritsVeterancy: false,
  skipIfSignificantlyAirborne: false, requiresLivePlayer: false, preserveLayer: false, invulnerableTimeMs: 0, spreadFormation: false,
});

export function extendWithB(ruleset: RulesetInput): RulesetInput {
  const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });
  const base = ruleset.objects.find((o) => o.id === 'fx.Airfield');

  const objects: Obj[] = [
    airfield(base),
    aircraft('fxb.Raptor', 160, {
      locomotorSets: [{ set: 'normal', refs: ['fxb.JetLoco'] }, { set: 'taxiing', refs: ['fxb.TaxiLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
      components: [{ key: 'ai', type: 'ai.jet', config: jetConfig(true) }],
    }),
    // a jet that wants to go home as soon as it has nothing to do (returnToBaseIdle 2 s)
    aircraft('fxb.IdleRaptor', 160, {
      locomotorSets: [{ set: 'normal', refs: ['fxb.JetLoco'] }, { set: 'taxiing', refs: ['fxb.TaxiLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
      components: [{ key: 'ai', type: 'ai.jet', config: jetConfig(true, { returnToBaseIdleMs: 2000 }) }],
    }),
    // a jet that bleeds 10 % of its health a second when it is out of ammo and its airfield is gone
    aircraft('fxb.FuelRaptor', 160, {
      locomotorSets: [{ set: 'normal', refs: ['fxb.JetLoco'] }, { set: 'taxiing', refs: ['fxb.TaxiLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
      components: [{ key: 'ai', type: 'ai.jet', config: jetConfig(true, { outOfAmmoDamagePerSecondPercent: 10 }) }],
    }),
    // helicopter produced on the pad (HeliPark01): no slot, vertical take-off, lands next to the airfield
    aircraft('fxb.PadHeli', 220, {
      kinds: ['producedAtHelipad'],
      locomotorSets: [{ set: 'normal', refs: ['fxb.HeliLoco'] }, { set: 'taxiing', refs: ['fxb.TaxiLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
      components: [{ key: 'ai', type: 'ai.jet', config: jetConfig(false) }],
    }),
    // a jet with flares: two flares a volley, three volleys 30 ticks apart, reload 120 ticks, evasion 30 %
    aircraft('fxb.FlareJet', 160, {
      locomotorSets: [{ set: 'normal', refs: ['fxb.JetLoco'] }, { set: 'taxiing', refs: ['fxb.TaxiLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
      components: [
        { key: 'ai', type: 'ai.jet', config: jetConfig(true) },
        {
          key: 'flares', type: 'countermeasures',
          config: {
            ...mux([]), flareTemplateName: 'fxb.Flare', flareBoneBaseName: 'Flare', volleySize: 2, volleyArcAngleDeg: 20, volleyVelocityFactor: 1,
            delayBetweenVolleysMs: 1000, numberOfVolleys: 3, reloadTimeMs: 4000, evasionRatePercent: 30, missileDecoyDelayMs: 200,
          },
        },
      ],
    }),
    {
      id: 'fxb.Flare',
      geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      kinds: ['projectile'],
      components: [physics, { key: 'life', type: 'lifetime', config: { minLifetimeMs: 3000, maxLifetimeMs: 3000 } }],
    },
    // the missile an anti-air launcher fires: flies 6 per tick (180/s) from the start
    {
      id: 'fxb.SmallMissile',
      geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      kinds: ['projectile', 'smallMissile'],
      components: [unitBody(10), { key: 'ai', type: 'ai.missile', config: { initialVelocityPerSec: 180, maxSpeedPerSec: 180, ignitionDelayMs: 0, distanceToTargetForLock: 40, fuelLifetimeMs: 20000, killSelfDelayMs: 100 } }],
    },
    {
      id: 'fxb.Launcher',
      geometry: { shape: 'box', majorRadius: 14, minorRadius: 10, height: 8 },
      vision: { range: 600 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.AaMissile' }] }],
      kinds: ['selectable', 'vehicle', 'canAttack'],
      components: [unitBody(300), { key: 'ai', type: 'ai.basic', config: aiCfg({ autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true } }) }, physics, die],
    },
    // (a battery shoots only on an order, so a test sees who fired because of whom) two batteries of this kind help each other: `fxb.Battery` asks neighbours (200) to join its shots; they answer with the secondary weapon, four shots
    {
      id: 'fxb.Battery',
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 15, height: 20 },
      vision: { range: 400 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      weaponSets: [{ key: '', conditions: [], shareReloadTime: true, weapons: [{ slot: 'primary', ref: 'fxb.BatteryGun' }, { slot: 'secondary', ref: 'fxb.BatteryAssist' }] }],
      kinds: ['selectable', 'structure', 'canAttack'],
      components: [
        structureBody(500),
        { key: 'ai', type: 'ai.basic', config: aiCfg({ autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: true } }) },
        { key: 'assist', type: 'assistedTargeting', config: { assistingClipSize: 4, assistingWeaponSlot: 'secondary', laserFromAssisted: null, laserToTarget: null } },
        die,
      ],
    },
    // the countermeasure scenario's twin of fxb.FlareJet: 100,000 hp and a stock of flares that outlasts the whole fight (600 single flares, one a tick, never reloaded)
    aircraft('fxb.FlareRich', 100000, {
      locomotorSets: [{ set: 'normal', refs: ['fxb.JetLoco'] }, { set: 'taxiing', refs: ['fxb.TaxiLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.RaptorMissile' }] }],
      components: [
        { key: 'ai', type: 'ai.jet', config: jetConfig(true) },
        {
          key: 'flares', type: 'countermeasures',
          config: {
            ...mux([]), flareTemplateName: 'fxb.Flare', flareBoneBaseName: 'Flare', volleySize: 1, volleyArcAngleDeg: 20, volleyVelocityFactor: 1,
            delayBetweenVolleysMs: 33, numberOfVolleys: 600, reloadTimeMs: 0, evasionRatePercent: 30, missileDecoyDelayMs: 200,
          },
        },
      ],
    }),
    // an anti-air launcher with exactly twenty missiles and no reload (fifty of them fire the scenario's thousand)
    {
      id: 'fxb.ClipLauncher',
      geometry: { shape: 'box', majorRadius: 14, minorRadius: 10, height: 8 },
      vision: { range: 600 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.AaMissileClip' }] }],
      kinds: ['selectable', 'vehicle', 'canAttack'],
      components: [unitBody(300), { key: 'ai', type: 'ai.basic', config: aiCfg({ autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true } }) }, physics, die],
    },
    // a spin-up gun: 400 ms between shots; 2 shots at one target make it "mean" (150 %), 6 "fast" (200 %); it coasts 1 s after the last shot
    {
      id: 'fxb.GatlingTank',
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
      vision: { range: 400 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.GatlingGun' }] }],
      kinds: ['selectable', 'vehicle', 'canAttack'],
      components: [unitBody(400), { key: 'ai', type: 'ai.basic', config: aiCfg({ autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: true } }) }, physics, die],
    },
    // a tank whose only weapon is the pod rockets (30 damage, four to a clip, 5 ticks apart, a 3 s reload): the heal scenario's damage dealer
    {
      id: 'fxb.RocketTank',
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
      vision: { range: 400 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.PodRockets' }] }],
      kinds: ['selectable', 'vehicle', 'canAttack'],
      components: [unitBody(400), { key: 'ai', type: 'ai.basic', config: aiCfg({ autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: true } }) }, physics, die],
    },
    // a unit with command buttons: rocket pods (fire on a point, needs an upgrade), a machine gun / grenade switch
    {
      id: 'fxb.PodTank',
      geometry: { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 },
      vision: { range: 400 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxb.PodGun' }, { slot: 'secondary', ref: 'fxb.PodRockets' }, { slot: 'tertiary', ref: 'fxb.PodBig' }] }],
      commandSet: 'fxb.PodSet',
      kinds: ['selectable', 'vehicle', 'canAttack'],
      components: [unitBody(400), { key: 'ai', type: 'ai.basic', config: aiCfg({ autoAcquire: { whenIdle: false, stealthed: false, notWhileAttacking: false, attackBuildings: true } }) }, physics, die],
    },
    // markers the air-death OCLs leave, one template each so a test can tell which effect ran
    ...MARKS.map((m): Obj => ({ id: `fxb.Mark${m}`, geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], kinds: ['projectile'], components: [] })),
    // a jet that dies the way a Raptor does: it falls, crashes, blows up. Death effects at 0 (initial), 20 ticks (secondary), the ground (hit ground), 30 ticks later (final)
    doomed('fxb.DoomedJet', ['fxb.JetLoco', 'fxb.TaxiLoco'], jetConfig(true), {
      key: 'slow', type: 'slowDeath.jet',
      config: {
        probabilityModifier: 10, destructionDelayMs: 0, oclOnGroundDeath: 'fxb.OclGroundDeath', oclInitialDeath: 'fxb.OclInitial', delaySecondaryFromInitialDeathMs: 700, oclSecondary: 'fxb.OclSecondary',
        oclHitGround: 'fxb.OclHitGround', delayFinalBlowUpFromHitGroundMs: 1000, oclFinalBlowUp: 'fxb.OclFinal', rollRate: 0, rollRateDeltaPercent: 100, pitchRate: 0, fallHowFastPercent: 50,
        phases: { initial: {}, midpoint: {}, final: {} },
      },
    }),
    // a helicopter that spirals down: spin between 90 and 180 deg/s, the blade comes off after 1 s, 1 s on the ground, then a hulk
    doomed('fxb.DoomedHeli', ['fxb.HeliLoco', 'fxb.TaxiLoco'], jetConfig(false), {
      key: 'slow', type: 'slowDeath.helicopter',
      config: {
        probabilityModifier: 10, destructionDelayMs: 0, spiralOrbitTurnRateDegPerSec: 90, spiralOrbitForwardSpeedPerSec: 30, spiralOrbitForwardSpeedDamping: 0.99,
        minSelfSpinDegPerSec: 90, maxSelfSpinDegPerSec: 180, selfSpinUpdateDelayMs: 100, selfSpinUpdateAmountDeg: 45, fallHowFastPercent: 50, minBladeFlyOffDelayMs: 1000, maxBladeFlyOffDelayMs: 1000,
        oclBlade: 'fxb.OclBlade', oclHitGround: 'fxb.OclHitGround', oclFinalBlowUp: 'fxb.OclFinal', delayFromGroundToFinalDeathMs: 1000, finalRubbleObject: 'fxb.Hulk', maxBrakingPerSec2: 99999,
        phases: { initial: {}, midpoint: {}, final: {} },
      },
    }),
    { id: 'fxb.Hulk', geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 4 }, armorSets: [{ key: '', conditions: [], armor: ARMOR }], kinds: ['vehicle', 'noCollide'], components: [{ key: 'life', type: 'lifetime', config: { minLifetimeMs: 3000, maxLifetimeMs: 3000 } }] },

    dummyTarget('fxb.Dummy', 5000),
    { ...dummyTarget('fxb.HeavyDummy', 100000), kinds: ['selectable', 'structure'], components: [structureBody(100000), die] },
  ];

  const weapons: Weapon[] = [
    {
      // 40 damage, range 200, 5 ticks apart, a clip of 4, back at an airfield only; the 30 degree aim delta is the Raptor's
      id: 'fxb.RaptorMissile', damage: { primary: 40, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
      range: 200, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 150, max: 150 }, clipSize: 4, clipReloadMs: 8000,
      autoReload: 'returnToBase', targets: ['ground', 'airborneVehicle'], bonuses: [], acceptableAimDeltaDeg: 30,
    },
    {
      id: 'fxb.BatteryGun', damage: { primary: 10, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
      range: 300, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 250, max: 250 }, clipSize: 4, clipReloadMs: 2000,
      autoReload: 'yes', targets: ['ground'], bonuses: [], requestAssistRange: 200,
    },
    {
      id: 'fxb.BatteryAssist', damage: { primary: 10, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
      range: 300, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 250, max: 250 }, clipSize: 4, clipReloadMs: 2000,
      autoReload: 'yes', targets: ['ground'], bonuses: [],
    },
    {
      id: 'fxb.GatlingGun', damage: { primary: 5, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' },
      range: 300, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 400, max: 400 }, clipSize: 0, clipReloadMs: 0,
      autoReload: 'yes', targets: ['ground'],
      bonuses: [{ condition: 'continuousFireMean', field: 'rateOfFire', percent: 150 }, { condition: 'continuousFireFast', field: 'rateOfFire', percent: 200 }],
      continuousFire: { oneShots: 2, twoShots: 6, coastMs: 1000 },
    },
    { id: 'fxb.PodGun', damage: { primary: 5, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range: 300, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 300, max: 300 }, clipSize: 0, clipReloadMs: 0, autoReload: 'yes', targets: ['ground'], bonuses: [] },
    // 4 rockets, 5 ticks apart, reload 3 s: the pods
    { id: 'fxb.PodRockets', damage: { primary: 30, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 300, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 150, max: 150 }, clipSize: 4, clipReloadMs: 3000, autoReload: 'yes', targets: ['ground'], bonuses: [] },
    // a weapon with no reload time at all: its fire button is always available
    { id: 'fxb.PodBig', damage: { primary: 90, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 300, minRange: 0, projectile: null, projectileSpeed: 1000, delayBetweenShotsMs: { min: 600, max: 600 }, clipSize: 0, clipReloadMs: 0, autoReload: 'yes', targets: ['ground'], bonuses: [] },
    {
      // a real missile at an aircraft: one every 30 ticks, 20 damage on a hit
      id: 'fxb.AaMissile', damage: { primary: 20, primaryRadius: 20, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
      range: 900, minRange: 0, projectile: 'fxb.SmallMissile', projectileSpeed: 180, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0,
      autoReload: 'yes', targets: ['airborneVehicle'], bonuses: [],
    },
    {
      // twenty missiles, one every 30 ticks, never reloaded
      id: 'fxb.AaMissileClip', damage: { primary: 20, primaryRadius: 20, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' },
      range: 900, minRange: 0, projectile: 'fxb.SmallMissile', projectileSpeed: 180, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 20, clipReloadMs: 0,
      autoReload: 'no', targets: ['airborneVehicle'], bonuses: [],
    },
  ];

  const locomotors: NonNullable<RulesetInput['locomotors']> = [
    {
      id: 'fxb.JetLoco', surfaces: ['air'], speed: 180, minSpeed: 60, minTurnSpeed: 150, acceleration: 90, braking: 10, lift: 135, turnRateDegPerSec: 120,
      preferredHeight: 60, appearance: 'wings', zAxis: 'surfaceRelativeHeight', circlingRadius: 90, airborneTargetingHeight: 30, apply2DFrictionWhenAirborne: true,
    },
    { id: 'fxb.TaxiLoco', surfaces: ['ground'], speed: 60, acceleration: 120, braking: 600, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' },
    {
      id: 'fxb.HeliLoco', surfaces: ['air'], speed: 120, acceleration: 60, braking: 240, lift: 120, turnRateDegPerSec: 180, preferredHeight: 50,
      appearance: 'hover', zAxis: 'surfaceRelativeHeight', airborneTargetingHeight: 30, apply2DFrictionWhenAirborne: true,
    },
  ];

  return {
    ...ruleset,
    objects: [...ruleset.objects, ...objects],
    weapons: [...(ruleset.weapons ?? []), ...weapons],
    objectCreationLists: [...(ruleset.objectCreationLists ?? []), ...MARKS.map((m) => ({ id: `fxb.Ocl${m}`, steps: [markStep(m)] }))],
    locomotors: [...(ruleset.locomotors ?? []), ...locomotors],
    upgrades: [...(ruleset.upgrades ?? []), { id: 'fxb.UpgradePods', type: 'object', cost: { money: 100, buildTimeSec: 1 } }],
    commandSets: [
      ...(ruleset.commandSets ?? []),
      { id: 'fxb.PodSet', slots: [{ slot: 1, command: 'fxb.CmdFirePods' }, { slot: 2, command: 'fxb.CmdFireBig' }, { slot: 3, command: 'fxb.CmdFireUpgraded' }, { slot: 4, command: 'fxb.CmdSwitchPods' }, { slot: 5, command: 'fxb.CmdSwitchGun' }] },
      { id: 'fxb.AirfieldSet', slots: [{ slot: 1, command: 'fxb.CmdTrainRaptor' }, { slot: 2, command: 'fxb.CmdTrainPadHeli' }, { slot: 3, command: 'fxb.CmdTrainFlareJet' }, { slot: 4, command: 'fxb.CmdTrainIdleRaptor' }, { slot: 5, command: 'fxb.CmdTrainFuelRaptor' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
    ],
    commands: [
      ...(ruleset.commands ?? []),
      cmd('fxb.CmdTrainRaptor', 'unitBuild', { object: 'fxb.Raptor' }),
      cmd('fxb.CmdTrainPadHeli', 'unitBuild', { object: 'fxb.PadHeli' }),
      cmd('fxb.CmdTrainFlareJet', 'unitBuild', { object: 'fxb.FlareJet' }),
      cmd('fxb.CmdTrainIdleRaptor', 'unitBuild', { object: 'fxb.IdleRaptor' }),
      cmd('fxb.CmdTrainFuelRaptor', 'unitBuild', { object: 'fxb.FuelRaptor' }),
      cmd('fxb.CmdFirePods', 'fireWeapon', { weaponSlot: 'secondary', options: ['needTargetPos'] }),
      cmd('fxb.CmdFireBig', 'fireWeapon', { weaponSlot: 'tertiary', options: ['needTargetPos'] }),
      cmd('fxb.CmdFireUpgraded', 'fireWeapon', { weaponSlot: 'primary', upgrade: 'fxb.UpgradePods', options: ['needUpgrade', 'needTargetPos'] }),
      cmd('fxb.CmdSwitchPods', 'switchWeapon', { weaponSlot: 'secondary', options: ['checkLike'] }),
      cmd('fxb.CmdSwitchGun', 'switchWeapon', { weaponSlot: 'primary', options: ['checkLike'] }),
    ],
  };
}
