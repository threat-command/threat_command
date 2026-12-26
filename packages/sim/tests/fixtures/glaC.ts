// Owner: WP-C (GLA milestone). The templates WP-C's tests and scenarios need beyond `fixture:gla`, ADDED to it (never an edit of `gla.ts`): spread the ruleset you are given and append.
// `fixture:glaC` (`glaCEngine.ts`) is `glaRuleset()` plus everything below with the real engine parts. Ids start `fxgc.`. Literal values chosen by hand, never read from Zero Hour data;
// every arithmetic that a scenario relies on is stated in the scenario's description.
//
//   deception   fxgc.BombTruck (disguise 60 ticks, reveal 30, reveal distance 100, innate stealth, delay 1 ms) + the disguise power (all three relations, like Command_DisguiseAsVehicle)
//               fxgc.Scanner (a stealth detector, range 100, rate 15 ticks), fxgc.Crusader (the vehicle it copies: a plain armed tank), fxgc.Rebel (booby trap + capture), fxgc.Hut (a garrison)
//   hijack      fxgc.Hijacker (+ `hijacker`), fxgc.Jeep (ejects a pilot), fxgc.Van (immune to capture), fxgc.Heli (an aircraft), fxgc.Bus (a transport)
//   car bomb    fxgc.Terrorist, fxgc.Car (a car-bomb weapon set)
//   sabotage    fxgc.Saboteur (all seven collides) and one target per building type: Plant (50 energy), Depot (a supply centre), Barracks, Factory (military factories), Hq (a command
//               centre with a power), Silo (a superweapon with a power), Net (an Internet Center with a hacker), Fake
//   AI          the fixture AI plan of `glaCPlan.ts`
import type { Component, ComponentFactory, RulesetInput } from '../../src';
import { setPowerCreator } from '../../src';
import { moduleKey } from '../../src/combat/slots';
import { skirmishRuleset } from './skirmish';
import { glaCPlan, glaCTruckPlan } from './glaCPlan';
import { abilityConfig } from './m6bC';
import { stealthBase, detectorBase, hutConfig } from './m6bB';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const mux = (triggeredBy: string[] = []) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false });
const noSubdual = { subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 };
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, ...noSubdual } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const physics = { key: 'physics', type: 'physics', config: {} };
const aiConfig = { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 500, forbidPlayerCommands: false, turretsLinked: false, turrets: [] };
const ai = { key: 'ai', type: 'ai.basic', config: aiConfig };
/** A unit that never picks a fight on its own (the Bomb Truck acts on orders). */
const passiveAi = { key: 'ai', type: 'ai.basic', config: { ...aiConfig, autoAcquire: { ...aiConfig.autoAcquire, whenIdle: false } } };
const crateCommon = { forbidOwnerPlayer: false, buildingPickup: true, humanOnly: false, pickupScience: null, requiredKindOf: [] as string[], forbiddenKindOf: [] as string[] };
const dieFilterAll = { deathTypes: ['normal', 'exploded', 'burned', 'crushed', 'poisoned', 'lasered', 'detonated', 'splatted'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [] as string[], requiredStatus: [] as string[] };
const powerBase = (specialPower: string) => ({ specialPower, startsPaused: false, scriptedSpecialPowerOnly: false, updateModuleStartsAttack: true });

const vehicle = (id: string, hp: number, extra: Partial<Obj> = {}): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
  ...extra,
  kinds: ['selectable', 'vehicle', ...(extra.kinds ?? [])],
  components: [body('body.active', hp), ...(extra.components ?? [ai]), physics, die],
});
const infantry = (id: string, extra: Partial<Obj> = {}): Obj => ({
  id,
  geometry: { shape: 'sphere', majorRadius: 4, minorRadius: 4, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.LegsLoco'] }],
  ...extra,
  kinds: ['selectable', 'infantry', 'canAttack', ...(extra.kinds ?? [])],
  components: [body('body.active', 100), ai, ...(extra.components ?? []), physics, die],
});
const building = (id: string, hp: number, extra: Partial<Obj> = {}): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 100 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  buildCompletion: 'placedByPlayer',
  ...extra,
  kinds: ['selectable', 'structure', 'immobile', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] as string[], ...extra });
const power = (id: string, token: string, reloadMs: number) => ({
  id, power: token, reloadMs, requiredScience: null, publicTimer: false, sharedSyncedTimer: false, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: false,
});
const gun = (id: string, damage: number, range = 100, extra: Record<string, unknown> = {}) => ({
  id, damage: { primary: damage, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'smallArms', deathType: 'normal' }, range, minRange: 0, projectile: null, projectileSpeed: 999,
  delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] as { condition: string; field: string; percent: number }[], ...extra,
});

/** The sticky bomb of a booby trap: a geometry-based blast, 100 inside the primary ring (host radius + 10) and 40 out to the secondary ring (host radius + 30). */
export const trapBlast = {
  id: 'fxgc.TrapBlast',
  damage: { primary: 100, primaryRadius: 10, secondary: 40, secondaryRadius: 30, type: 'explosion', deathType: 'exploded' },
  range: 0, minRange: 0, projectile: null, projectileSpeed: 999, delayBetweenShotsMs: { min: 500, max: 500 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] as { condition: string; field: string; percent: number }[],
};

/** The Bomb Truck's stealth module, as the stock INI gives it (delay 1 ms, disguise 2,000 ms = 60 ticks, reveal 1,000 ms = 30, reveal distance 100). */
export const bombTruckStealth = {
  ...stealthBase, stealthDelayMs: 1, innateStealth: true, orderIdleEnemiesToAttackMeUponReveal: true, disguiseTransitionTimeMs: 2000, disguiseRevealTransitionTimeMs: 1000, disguisesAsTeam: true,
  revealDistanceFromTarget: 100,
};

export function extendWithC(ruleset: RulesetInput): RulesetInput {
  const base = ruleset.objects ?? [];
  const cloneOf = (id: string, as: string, kinds: string[]): Obj => {
    const o = base.find((x) => x.id === id) as Obj;
    return { ...o, id: as, kinds: [...(o.kinds ?? []), ...kinds] };
  };
  const objects: Obj[] = [
    // ── deception ──
    vehicle('fxgc.BombTruck', 150, {
      kinds: ['canAttack', 'disguiser'],
      cost: { money: 300, buildTimeSec: 5, refund: 0 },
      buildable: 'yes',
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxgc.TruckBomb' }] }],
      components: [
        passiveAi,
        { key: 'stealth', type: 'stealth', config: bombTruckStealth },
        { key: 'dpower', type: 'power.ability', config: powerBase('fxgc.PowerDisguise') },
        { key: 'disguise', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxgc.PowerDisguise', startAbilityRange: 1000000, approachRequiresLos: false }) },
      ],
      commandSet: 'fxgc.TruckSet',
    }),
    // a second truck with a short transition: disguised at once (the module's zero-length path) for the rules that do not care about timing
    vehicle('fxgc.QuickTruck', 150, {
      kinds: ['canAttack', 'disguiser'],
      weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxgc.TruckBomb' }] }],
      components: [passiveAi, { key: 'stealth', type: 'stealth', config: { ...bombTruckStealth, disguiseTransitionTimeMs: 0, disguiseRevealTransitionTimeMs: 0 } }],
    }),
    vehicle('fxgc.Crusader', 400, { kinds: ['canAttack'], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] }] }),
    building('fxgc.Scanner', 300, { components: [{ key: 'detector', type: 'stealthDetector', config: detectorBase }] }),
    building('fxgc.Hut', 300, {
      kinds: ['civilian'],
      components: [{ key: 'garrison', type: 'container.garrison', config: { ...hutConfig, healObjects: false } }],
    }),
    infantry('fxgc.Rebel', {
      commandSet: 'fxgc.RebelSet',
      components: [
        { key: 'cpower', type: 'power.ability', config: powerBase('fxgc.PowerCapture') },
        { key: 'capture', type: 'specialAbility', config: abilityConfig({ specialPower: 'fxgc.PowerCapture', startAbilityRange: 5, unpackTimeMs: 1000, preparationTimeMs: 3000, packTimeMs: 1000 }) },
        { key: 'bpower', type: 'power.ability', config: powerBase('fxgc.PowerBoobyTrap') },
        {
          key: 'trap',
          type: 'specialAbility',
          config: abilityConfig({
            specialPower: 'fxgc.PowerBoobyTrap', startAbilityRange: 5, specialObject: 'fxgc.BoobyTrap', maxSpecialObjects: 100, specialObjectsPersistWhenOwnerDies: true, specialObjectsPersistent: true,
          }),
        },
      ],
    }),
    // the sticky bomb of the booby trap: kind `boobyTrap`, rides its host, blasts a ring by the host's size
    {
      id: 'fxgc.BoobyTrap',
      kinds: ['boobyTrap', 'immobile', 'unattackable'],
      geometry: { shape: 'sphere', majorRadius: 2, minorRadius: 2, height: 2 },
      armorSets: [{ key: '', conditions: [], armor: ARMOR }],
      components: [body('body.active', 10), { key: 'sticky', type: 'stickyBomb', config: { offsetZ: 0, geometryBasedDamageWeapon: 'fxgc.TrapBlast' } }, die],
    },
    // ── hijack and car bomb ──
    infantry('fxgc.Hijacker', {
      commandSet: 'fxg.HijackerSet',
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      components: [
        { key: 'hijacker', type: 'hijacker', config: { parachuteName: null } },
        { key: 'hijack', type: 'infiltrate.hijack', config: { ...crateCommon, requiredKindOf: ['vehicle'] } },
        { key: 'hunt', type: 'commandButtonHunt', config: {} },
      ],
    }),
    vehicle('fxgc.Jeep', 200, { experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true }, components: [ai, { key: 'eject', type: 'death.ejectPilot', config: { ...dieFilterAll, groundOcl: null, airOcl: null } }] }),
    vehicle('fxgc.Van', 200, { kinds: ['immuneToCapture'], components: [ai, { key: 'eject', type: 'death.ejectPilot', config: { ...dieFilterAll, groundOcl: null, airOcl: null } }] }),
    // a transport (its passengers are the slot a test fakes): an empty one may be taken, a full one may not
    vehicle('fxgc.Bus', 200, { kinds: ['transport'] }),
    vehicle('fxgc.Heli', 100, { kinds: ['aircraft'], components: [ai, { key: 'eject', type: 'death.ejectPilot', config: { ...dieFilterAll, groundOcl: null, airOcl: null } }] }),
    infantry('fxgc.Terrorist', {
      commandSet: 'fxg.TerroristSet',
      components: [{ key: 'bomb', type: 'infiltrate.carBomb', config: { ...crateCommon, requiredKindOf: ['vehicle'] } }, { key: 'hunt', type: 'commandButtonHunt', config: {} }],
    }),
    // a civilian car with a car-bomb weapon set (the set is chosen by the flag `carBomb`)
    vehicle('fxgc.Car', 100, {
      kinds: ['canAttack'],
      weaponSets: [
        { key: '', conditions: [], weapons: [] },
        { key: 'bomb', conditions: ['carBomb'], weapons: [{ slot: 'primary', ref: 'fxgc.CarBombGun' }] },
      ],
    }),
    // ── sabotage ──
    infantry('fxgc.Saboteur', {
      commandSet: 'fxg.SaboteurSet',
      components: [
        { key: 'power', type: 'infiltrate.powerPlant', config: { ...crateCommon, sabotagePowerDurationMs: 30000 } },
        { key: 'supply', type: 'infiltrate.supplyCenter', config: { ...crateCommon, stealCashAmount: 1000 } },
        { key: 'factory', type: 'infiltrate.militaryFactory', config: { ...crateCommon, sabotageDurationMs: 30000 } },
        { key: 'cc', type: 'infiltrate.commandCenter', config: crateCommon },
        { key: 'super', type: 'infiltrate.superweapon', config: crateCommon },
        { key: 'net', type: 'infiltrate.internetCenter', config: { ...crateCommon, sabotageDurationMs: 15000 } },
        { key: 'fake', type: 'infiltrate.fakeBuilding', config: crateCommon },
        { key: 'hunt', type: 'commandButtonHunt', config: {} },
      ],
    }),
    cloneOf('fx.PowerPlant', 'fxgc.Plant', ['fsPower']),
    cloneOf('fx.SupplyCenter', 'fxgc.Depot', ['fsSupplyCenter']),
    cloneOf('fx.Barracks', 'fxgc.Barracks', ['fsBarracks']),
    cloneOf('fx.WarFactory', 'fxgc.Factory', ['fsWarFactory']),
    building('fxgc.Hq', 800, { kinds: ['commandCenter'], commandSet: 'fxgc.HqSet', components: [{ key: 'sneak', type: 'fxgc.sneak', config: { power: 'fxgc.PowerHq', startObject: 'fxgc.SneakStart' } }] }),
    building('fxgc.Silo', 800, { kinds: ['fsSuperweapon'], components: [{ key: 'sneak', type: 'fxg.sneak', config: { power: 'fxgc.PowerSilo', startObject: 'fxg.TunnelStart' } }] }),
    building('fxgc.Net', 600, {
      kinds: ['fsInternetCenter'],
      components: [{ key: 'garrison', type: 'container.garrison', config: { ...hutConfig, healObjects: false } }],
    }),
    building('fxgc.Fake', 400, { kinds: ['fsFake'] }),
    // an enemy of the saboteur that is none of the seven: a refusal
    building('fxgc.Wall', 400, {}),
    // ── AI: a Ranger that hides when it stands still (the team of the AI plan), buildable at the fixture barracks ──
    (() => {
      const r = cloneOf('fx.Ranger', 'fxgc.Stalker', []);
      return { ...r, components: [...(r.components ?? []), { key: 'stealth', type: 'stealth', config: { ...stealthBase, stealthDelayMs: 1, stealthForbiddenConditions: ['moving'] } }] } as Obj;
    })(),
    // ── AI: the object the Sneak Attack stand-in makes, tagged so that its death says "the power completed", and a rebuild hole (the kind the planner looks for) ──
    building('fxgc.SneakStart', 200, {
      geometry: { shape: 'box', majorRadius: 10, minorRadius: 10, height: 10 },
      components: [
        { key: 'done', type: 'death.powerCompletion', config: { ...dieFilterAll, specialPower: 'fxgc.PowerHq' } },
        { key: 'life', type: 'lifetime', config: { minLifetimeMs: 3000, maxLifetimeMs: 3000 } }, // the start object lives 3 s = 90 ticks, then the power has "completed"
      ],
    }),
    building('fxgc.Hole', 500, { kinds: ['rebuildHole'], geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 5 } }),
  ];
  return {
    ...ruleset,
    objects: [...base, ...objects],
    weapons: [...(ruleset.weapons ?? []), trapBlast, gun('fxgc.CarBombGun', 300), gun('fxgc.TruckBomb', 300, 20)],
    commandSets: [
      ...(ruleset.commandSets ?? []).map((set) => (set.id === 'fx.BarracksSet' ? { ...set, slots: [...set.slots, { slot: 2, command: 'fxgc.CmdTrainStalker' }, { slot: 3, command: 'fxgc.CmdTrainTruck' }] } : set)),
      { id: 'fxgc.TruckSet', slots: [{ slot: 1, command: 'fxgc.CmdDisguise' }] },
      { id: 'fxgc.RebelSet', slots: [{ slot: 1, command: 'fxgc.CmdCapture' }, { slot: 2, command: 'fxgc.CmdBoobyTrap' }] },
      { id: 'fxgc.HqSet', slots: [{ slot: 1, command: 'fxgc.CmdHq' }] },
    ],
    commands: [
      ...(ruleset.commands ?? []),
      cmd('fxgc.CmdDisguise', 'specialPower', { specialPower: 'fxgc.PowerDisguise', options: ['needTargetEnemyObject', 'needTargetNeutralObject', 'needTargetAllyObject', 'okForMultiSelect', 'contextModeCommand'] }),
      cmd('fxgc.CmdCapture', 'specialPower', { specialPower: 'fxgc.PowerCapture', options: ['needTargetEnemyObject', 'needTargetNeutralObject'] }),
      cmd('fxgc.CmdTrainStalker', 'unitBuild', { object: 'fxgc.Stalker' }),
      cmd('fxgc.CmdTrainTruck', 'unitBuild', { object: 'fxgc.BombTruck' }),
      cmd('fxgc.CmdHq', 'specialPowerConstruct', { object: 'fxg.TunnelStart', specialPower: 'fxgc.PowerHq', options: [] }),
      cmd('fxgc.CmdBoobyTrap', 'specialPower', { specialPower: 'fxgc.PowerBoobyTrap', options: ['needTargetNeutralObject', 'needTargetAllyObject'] }),
    ],
    factions: [
      ...(ruleset.factions ?? []),
      {
        id: 'fxgc.AiGlaTrucks', side: 'fx.gla', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [], purchaseScienceSets: [], powerShortcutSet: null,
      },
      {
        id: 'fxgc.AiGla', side: 'fx.gla', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [], purchaseScienceSets: [], powerShortcutSet: null,
      },
    ],
    skirmishAi: [...(ruleset.skirmishAi ?? []), glaCPlan(), glaCTruckPlan()],
    // the AI's pacing and the vision values: the skirmish fixture's, literal
    gameData: { ...(ruleset.gameData ?? {}), aiData: skirmishRuleset().gameData?.aiData, vision: skirmishRuleset().gameData?.vision } as RulesetInput['gameData'],
    specialPowers: [
      ...(ruleset.specialPowers ?? []),
      power('fxgc.PowerDisguise', 'disguiseAsVehicle', 100),
      power('fxgc.PowerCapture', 'infantryCaptureBuilding', 100),
      power('fxgc.PowerBoobyTrap', 'boobyTrap', 100),
      power('fxgc.PowerHq', 'spawn', 3000),
      power('fxgc.PowerSilo', 'spawn', 4500),
    ],
  };
}

/**
 * `fxgc.sneak`: `fxg.sneak` (the phase 0 stand-in for `power.spawn` with `createAtLocation`) plus the creator tag of EA's OCL runtime: the object it makes carries "the object that fired the
 * power", so its `death.powerCompletion` can say which power completed (`specialPowerCompleted`, the AI's `playerCompletedSpecialPower`).
 */
export const fxgcSneakFactory: ComponentFactory = {
  type: 'fxgc.sneak',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as { power: string; startObject: string };
    return {
      type: 'fxgc.sneak',
      key: moduleKey(obj, ctx, 'fxgc.sneak'),
      onCreate() {
        ctx.world.powers.register(obj, cfg.power, {
          initiate(target) {
            if (target.pos === undefined) return false;
            const start = ctx.world.create(cfg.startObject, obj.owner, { x: target.pos.x, y: target.pos.y, z: 0 }, target.yaw ?? 0);
            setPowerCreator(start, obj.id);
            ctx.world.buildComplete(start);
            return true;
          },
        });
      },
      onBuildComplete() {
        ctx.world.powers.onSpecialPowerCreation(obj);
      },
      writeHash() {},
    };
  },
};

export const glaCFactories: readonly ComponentFactory[] = [fxgcSneakFactory];
void mux;
void skirmishRuleset;
