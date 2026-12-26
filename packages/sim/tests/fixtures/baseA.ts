// WP-A's additions to `fixture:base` (plan 12: each package spreads the base ruleset, never edits it): a test factory with one
// button per availability rule, an overcharge power plant, a tank carrying all the upgrade modules, a rider host with two
// conflicting spawn upgrades, and a world helper. Literal values chosen by hand, never read from Zero Hour data. Ids start `fx.`.

import { compileContent, createSim, flat, realParts } from '../../src';
import type { ComponentFactory, MapSource, PlayerSetup, Services, RulesetInput, SimEvent, World } from '../../src';
import { baseRuleset } from './base';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const mux = (triggeredBy: string[] = [], over: Record<string, unknown> = {}) => ({ triggeredBy, conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false, ...over });
const body = (type: 'body.active' | 'body.structure', hp: number) => ({ key: 'body', type, config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const aiBasic = { key: 'ai', type: 'ai.basic', config: { autoAcquire: { whenIdle: true, stealthed: false, notWhileAttacking: false, attackBuildings: true }, moodCheckRateMs: 1000, forbidPlayerCommands: false, turretsLinked: false, turrets: [] } };
const exitDefault = { key: 'exit', type: 'productionExit.default', config: { unitCreatePoint: p3(30, 0), naturalRallyPoint: p3(60, 0), useSpawnRallyPoint: false } };
const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });

const structure = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
  vision: { range: 200 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  ...extra,
  kinds: ['selectable', 'structure', ...(extra.kinds ?? [])],
  components: [body('body.structure', hp), ...(extra.components ?? []), die],
});

const unit = (id: string, hp: number, extra: Partial<Obj>): Obj => ({
  id,
  geometry: { shape: 'box', majorRadius: 12, minorRadius: 8, height: 8 },
  vision: { range: 150 },
  armorSets: [{ key: '', conditions: [], armor: ARMOR }],
  locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }],
  ...extra,
  kinds: ['selectable', ...(extra.kinds ?? ['vehicle'])],
  components: [body('body.active', hp), ...(extra.components ?? []), { key: 'physics', type: 'physics', config: {} }, die],
});

/** A cheap unit the test factory sells; `extra` sets limits, buildable status and prerequisites. */
const cheap = (id: string, extra: Partial<Obj> = {}): Obj => unit(id, 100, { cost: { money: 100, buildTimeSec: 2, refund: 0 }, buildable: 'yes', components: [aiBasic], ...extra });

export function baseARuleset(): RulesetInput {
  const base = baseRuleset();
  const objects: Obj[] = [
    // A producer whose buttons exercise every rule of the availability function (queue of 3, default exit).
    structure('fx.TestFactory', 800, {
      commandSet: 'fx.TestFactorySet',
      components: [
        { key: 'production', type: 'production', config: { maxQueueEntries: 3, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [{ object: 'fx.Pair', quantity: 2 }], disabledTypesToProcess: ['held'] } },
        exitDefault,
      ],
    }),
    cheap('fx.Plain'),
    cheap('fx.Pair'),
    cheap('fx.Hidden', { buildable: 'no' }),
    cheap('fx.AiOnly', { buildable: 'aiOnly' }),
    cheap('fx.Limited', { maxSimultaneousOfType: 2 }),
    cheap('fx.LinkA', { maxSimultaneousOfType: 1, maxSimultaneousLinkKey: 'fx.Link' }),
    cheap('fx.LinkB', { maxSimultaneousOfType: 1, maxSimultaneousLinkKey: 'fx.Link' }),
    cheap('fx.Gated', { prerequisites: [{ science: 'fx.SCIENCE_Rank2' }, { anyOfObjects: ['fx.PowerPlant'] }] }),
    cheap('fx.Free', { buildable: 'ignorePrerequisites', prerequisites: [{ anyOfObjects: ['fx.WarFactory'] }] }),
    cheap('fx.NotInSet'),
    cheap('fx.Triple'),
    // A unit worth an explicit number of skill points per veterancy level (the experience values below are different on purpose).
    unit('fx.Worth', 100, { skillPointValue: [7, 8, 9, 10], experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true }, components: [aiBasic] }),
    cheap('fx.OnlyEmpty'),
    // A queue exit with a burst of 2 and a 1 s delay, whose Triple yields three units per entry.
    structure('fx.BurstFactory', 800, {
      commandSet: 'fx.BurstFactorySet',
      components: [
        { key: 'production', type: 'production', config: { maxQueueEntries: 9, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [{ object: 'fx.Triple', quantity: 3 }], disabledTypesToProcess: ['held'] } },
        { key: 'exit', type: 'productionExit.queue', config: { unitCreatePoint: p3(35, 0), naturalRallyPoint: p3(70, 0), exitDelayMs: 1000, initialBurst: 2, allowAirborneCreation: false } },
      ],
    }),
    // The supply-center exit: whatever it makes starts gathering.
    structure('fx.TruckFactory', 800, {
      commandSet: 'fx.TruckFactorySet',
      components: [
        { key: 'production', type: 'production', config: { maxQueueEntries: 9, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] } },
        { key: 'exit', type: 'productionExit.supplyCenter', config: { unitCreatePoint: p3(30, 10), naturalRallyPoint: p3(60, 10), grantTemporaryStealthMs: 0 } },
      ],
    }),
    // An overcharge-capable plant: 10 power, +5 from control rods and +5 from overcharge, rods extend in 2 s.
    structure('fx.PlantOC', 600, {
      cost: { money: 800, buildTimeSec: 10, refund: 0 },
      buildable: 'yes',
      energy: { production: 10, bonus: 5 },
      commandSet: 'fx.PlantOCSet',
      components: [
        { key: 'production', type: 'production', config: { maxQueueEntries: 3, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] } },
        { key: 'plant', type: 'powerPlant', config: { rodsExtendTimeMs: 2000 } },
        { key: 'rods', type: 'upgrade.powerPlant', config: mux(['fx.UpgradeControlRods']) },
        { key: 'oc', type: 'overcharge', config: { healthPercentToDrainPerSecond: 3, notAllowedWhenHealthBelowPercent: 50 } },
      ],
    }),
    // A tank carrying one module of each simple upgrade type.
    unit('fx.UpgTank', 400, {
      kinds: ['vehicle', 'canAttack'],
      commandSet: 'fx.UpgTankSet',
      experience: { value: [20, 20, 40, 80], required: [0, 100, 200, 400], trainable: true },
      weaponSets: [
        { key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fx.TankGun' }] },
        { key: 'playerUpgrade', conditions: ['playerUpgrade'], weapons: [{ slot: 'primary', ref: 'fx.TankGun2' }] },
      ],
      armorSets: [{ key: '', conditions: [], armor: ARMOR }, { key: 'playerUpgrade', conditions: ['playerUpgrade'], armor: 'fx.PlusArmor' }],
      locomotorSets: [{ set: 'normal', refs: ['fx.TreadLoco'] }, { set: 'normalUpgraded', refs: ['fx.FastLoco'] }],
      components: [
        aiBasic,
        { key: 'u.armor', type: 'upgrade.armorSet', config: mux(['fx.UpgArmor']) },
        { key: 'u.weapon', type: 'upgrade.weaponSet', config: mux(['fx.UpgWeapon']) },
        { key: 'u.bonus', type: 'upgrade.weaponBonus', config: mux(['fx.UpgBonus']) },
        { key: 'u.health', type: 'upgrade.maxHealth', config: { ...mux(['fx.UpgHealth']), addMaxHealth: 100, changeType: 'addCurrent' } },
        { key: 'u.xp', type: 'upgrade.experienceScalar', config: { ...mux(['fx.UpgXp']), addXPScalar: 1 } },
        { key: 'u.loco', type: 'upgrade.locomotorSet', config: mux(['fx.UpgLoco']) },
        { key: 'u.cmd', type: 'upgrade.commandSet', config: { ...mux(['fx.UpgCmd']), commandSet: 'fx.UpgTankSet2', commandSetAlt: 'fx.UpgTankSetAlt', triggerAlt: 'fx.UpgCmdAlt' } },
        { key: 'u.cond', type: 'upgrade.modelCondition', config: { ...mux(['fx.UpgCond']), conditionFlag: 'night' } },
        { key: 'u.sub', type: 'upgrade.subObjects', config: { ...mux(['fx.UpgSub']), showSubObjects: ['GUN02'], hideSubObjects: ['GUN01'] } },
        { key: 'u.power', type: 'upgrade.unpausePower', config: { ...mux(['fx.UpgPower']), specialPower: 'fx.SpecialA' } },
        { key: 'u.science', type: 'upgrade.grantScience', config: { ...mux(['fx.UpgScience']), grantScience: 'fx.SCIENCE_Rank3' } },
        { key: 'u.spawn', type: 'upgrade.spawn', config: { ...mux(['fx.UpgSpawn']), ocl: 'fx.OclReplacement' } },
        { key: 'u.fire', type: 'upgrade.passengersFire', config: mux(['fx.UpgFire']) },
        // "all triggers" and removal: `a` AND `b` fire it; firing removes `fx.UpgSpawn`.
        { key: 'u.both', type: 'upgrade.modelCondition', config: { ...mux(['fx.UpgBothA', 'fx.UpgBothB'], { requiresAllTriggers: true, removesUpgrades: ['fx.UpgSpawn'] }), conditionFlag: 'snow' } },
      ],
    }),
    // An unarmed 400 hit point target whose armour set changes with the player upgrade fx.UpgArmor (50 percent of armour piercing).
    unit('fx.Target', 400, {
      armorSets: [{ key: '', conditions: [], armor: ARMOR }, { key: 'playerUpgrade', conditions: ['playerUpgrade'], armor: 'fx.PlusArmor' }],
      components: [aiBasic, { key: 'u.armor', type: 'upgrade.armorSet', config: mux(['fx.UpgArmor']) }],
    }),
    // A host with two mutually exclusive spawn upgrades, like the Overlord's riders; its rider removes the upgrade when it dies.
    unit('fx.Host', 600, {
      commandSet: 'fx.HostSet',
      components: [
        aiBasic,
        { key: 'production', type: 'production', config: { maxQueueEntries: 3, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] } },
        { key: 'u.gatling', type: 'upgrade.spawn', config: { ...mux(['fx.UpgRiderGatling'], { conflictsWith: ['fx.UpgRiderBunker'] }), ocl: 'fx.OclReplacement' } },
        { key: 'u.bunker', type: 'upgrade.spawn', config: { ...mux(['fx.UpgRiderBunker'], { conflictsWith: ['fx.UpgRiderGatling'] }), ocl: 'fx.OclReplacement' } },
      ],
    }),
    cheap('fx.Rider', { cost: { money: 0, buildTimeSec: 1, refund: 0 }, buildable: 'no', components: [aiBasic, { key: 'free', type: 'death.removeUpgrade', config: { upgradeName: 'fx.UpgRiderGatling' } }] }),
  ];
  const extraCommands = [
    cmd('fx.CmdPlain', 'unitBuild', { object: 'fx.Plain' }),
    cmd('fx.CmdPair', 'unitBuild', { object: 'fx.Pair' }),
    cmd('fx.CmdHidden', 'unitBuild', { object: 'fx.Hidden' }),
    cmd('fx.CmdAiOnly', 'unitBuild', { object: 'fx.AiOnly' }),
    cmd('fx.CmdLimited', 'unitBuild', { object: 'fx.Limited' }),
    cmd('fx.CmdLinkA', 'unitBuild', { object: 'fx.LinkA' }),
    cmd('fx.CmdLinkB', 'unitBuild', { object: 'fx.LinkB' }),
    cmd('fx.CmdGated', 'unitBuild', { object: 'fx.Gated' }),
    cmd('fx.CmdFree', 'unitBuild', { object: 'fx.Free' }),
    cmd('fx.CmdSciUpgrade', 'playerUpgrade', { upgrade: 'fx.UpgSci', sciences: ['fx.SCIENCE_Rank2'] }),
    cmd('fx.CmdOnlyEmpty', 'unitBuild', { object: 'fx.OnlyEmpty', options: ['notQueueable'] }),
    cmd('fx.CmdOvercharge', 'toggleOvercharge'),
    cmd('fx.CmdTriple', 'unitBuild', { object: 'fx.Triple' }),
    cmd('fx.CmdTrainRedGuard', 'unitBuild', { object: 'fx.RedGuard' }),
    cmd('fx.CmdTruck', 'unitBuild', { object: 'fx.Truck' }),
    cmd('fx.CmdGatling', 'objectUpgrade', { upgrade: 'fx.UpgRiderGatling' }),
    cmd('fx.CmdBunker', 'objectUpgrade', { upgrade: 'fx.UpgRiderBunker' }),
    cmd('fx.CmdRods', 'objectUpgrade', { upgrade: 'fx.UpgradeControlRods' }),
    cmd('fx.CmdCancelUnit', 'cancelUnitBuild'),
    cmd('fx.CmdStop', 'stop'),
    cmd('fx.CmdSpecial', 'specialPower', { specialPower: 'fx.SpecialA' }),
    cmd('fx.CmdEvacuate', 'evacuate'),
  ];
  const objectUpgrades = ['UpgWeapon', 'UpgBonus', 'UpgHealth', 'UpgXp', 'UpgLoco', 'UpgCmd', 'UpgCmdAlt', 'UpgCond', 'UpgSub', 'UpgPower', 'UpgScience', 'UpgSpawn', 'UpgFire', 'UpgBothA', 'UpgBothB', 'UpgRiderGatling', 'UpgRiderBunker'];
  return {
    ...base,
    // The China barracks of the base fixture shares the USA barracks' command set (no Red Guard button): give it its own.
    objects: [...(base.objects ?? []).map((o) => (o.id === 'fx.ChinaBarracks' ? { ...o, commandSet: 'fx.ChinaBarracksSet' } : o)), ...objects],
    weapons: [
      ...(base.weapons ?? []),
      { id: 'fx.TankGun2', damage: { primary: 80, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'armorPiercing', deathType: 'normal' }, range: 150, minRange: 0, projectile: null, projectileSpeed: 400, delayBetweenShotsMs: { min: 1000, max: 1000 }, clipSize: 0, clipReloadMs: 0, targets: ['ground'], bonuses: [] },
    ],
    armors: [...(base.armors ?? []), { id: 'fx.PlusArmor', damagePercent: { armorPiercing: 50, smallArms: 50, normal: 50, unresistable: 100 } }],
    locomotors: [...(base.locomotors ?? []), { id: 'fx.FastLoco', surfaces: ['ground'], speed: 120, acceleration: 600, braking: 900, turnRateDegPerSec: 180, appearance: 'treads', zAxis: 'noZMotiveForce' }],
    upgrades: [
      ...(base.upgrades ?? []),
      { id: 'fx.UpgArmor', type: 'player', cost: { money: 400, buildTimeSec: 10 } },
      { id: 'fx.UpgSci', type: 'player', cost: { money: 300, buildTimeSec: 10 } },
      ...objectUpgrades.map((u) => ({ id: `fx.${u}`, type: 'object' as const, cost: { money: 200, buildTimeSec: 10 } })),
    ],
    commandSets: [
      ...(base.commandSets ?? []),
      {
        id: 'fx.TestFactorySet',
        slots: [
          { slot: 1, command: 'fx.CmdPlain' }, { slot: 2, command: 'fx.CmdPair' }, { slot: 3, command: 'fx.CmdHidden' }, { slot: 4, command: 'fx.CmdAiOnly' },
          { slot: 5, command: 'fx.CmdLimited' }, { slot: 6, command: 'fx.CmdLinkA' }, { slot: 7, command: 'fx.CmdLinkB' }, { slot: 8, command: 'fx.CmdGated' },
          { slot: 9, command: 'fx.CmdFree' }, { slot: 10, command: 'fx.CmdSciUpgrade' }, { slot: 11, command: 'fx.CmdOnlyEmpty' }, { slot: 12, command: 'fx.CmdCancelUnit' },
          { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' },
        ],
      },
      { id: 'fx.ChinaBarracksSet', slots: [{ slot: 1, command: 'fx.CmdTrainRedGuard' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fx.BurstFactorySet', slots: [{ slot: 1, command: 'fx.CmdTriple' }, { slot: 13, command: 'fx.CmdRally' }] },
      { id: 'fx.TruckFactorySet', slots: [{ slot: 1, command: 'fx.CmdTruck' }, { slot: 13, command: 'fx.CmdRally' }] },
      { id: 'fx.PlantOCSet', slots: [{ slot: 1, command: 'fx.CmdRods' }, { slot: 2, command: 'fx.CmdOvercharge' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fx.HostSet', slots: [{ slot: 1, command: 'fx.CmdGatling' }, { slot: 2, command: 'fx.CmdBunker' }, { slot: 3, command: 'fx.CmdSpecial' }, { slot: 4, command: 'fx.CmdEvacuate' }, { slot: 5, command: 'fx.CmdStop' }] },
      { id: 'fx.UpgTankSet', slots: [{ slot: 1, command: 'fx.CmdStop' }] },
      { id: 'fx.UpgTankSet2', slots: [{ slot: 1, command: 'fx.CmdStop' }, { slot: 2, command: 'fx.CmdSell' }] },
      { id: 'fx.UpgTankSetAlt', slots: [{ slot: 3, command: 'fx.CmdSell' }] },
    ],
    commands: [...(base.commands ?? []), ...extraCommands],
  };
}

export interface AWorld {
  world: World;
  /** Every event so far. */
  events: SimEvent[];
  /** Runs `n` ticks (default 1); returns the events of just those ticks. */
  step(n?: number): SimEvent[];
  ofType<T extends SimEvent['type']>(type: T, from?: number): Extract<SimEvent, { type: T }>[];
}

export interface AWorldOptions {
  /** Extra component factories (a stand-in for a component another package owns). */
  factories?: readonly ComponentFactory[];
  money?: number;
  /** Game setup "Build queue size" (`SimConfig.queueLimit`). */
  queueLimit?: number;
  /** Game setup "No rush" (`SimConfig.noRushTicks`). */
  noRushTicks?: number;
  players?: readonly PlayerSetup[];
  ruleset?: RulesetInput;
  map?: MapSource;
  seed?: number;
  /** Replaces engine services (a stand-in for the build assistant of WP-B). */
  services?: Partial<Services>;
}

/** A world over the real engine parts (`realParts`, the same assembly the CLI and the browser worker use), with debug commands on. */
export function aWorld(opts: AWorldOptions = {}): AWorld {
  const ruleset = opts.ruleset ?? baseARuleset();
  const content = compileContent(ruleset);
  const map = opts.map ?? flat(120, 80);
  const parts = realParts(map, content);
  const players: readonly PlayerSetup[] = opts.players ?? [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: opts.money ?? 10000, relations: [{ with: 2, relation: 'enemies' }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: opts.money ?? 10000 },
  ];
  const world = createSim({ seed: opts.seed ?? 1, content: parts.content ?? content, map, players, factories: [...parts.factories, ...(opts.factories ?? [])], services: { ...parts.services, ...(opts.services ?? {}) }, debugCommands: true, ...(opts.queueLimit === undefined ? {} : { queueLimit: opts.queueLimit }), ...(opts.noRushTicks === undefined ? {} : { noRushTicks: opts.noRushTicks }) });
  parts.bind?.(world);
  const events: SimEvent[] = [];
  return {
    world,
    events,
    step(n = 1): SimEvent[] {
      const mine: SimEvent[] = [];
      for (let i = 0; i < n; i++) mine.push(...world.step().events);
      events.push(...mine);
      return mine;
    },
    ofType: (type, from = 0) => events.slice(from).filter((e): e is Extract<SimEvent, { type: typeof type }> => e.type === type),
  };
}

export { baseRuleset };
