// Ruleset kinds Milestone 5 adds to `SimContent` (plan 5.6): upgrades, sciences, command sets, commands, crates, object
// creation lists and factions. The input types are structural subsets of the `gen.rules/1` and `gen.rules/2` entries
// (`@threat-command/packs` `UpgradeEntryV0` ... `CrateEntryV2`), so a loaded pack passes straight in; `unmapped` blocks are never read.
// A v1 pack has no `crates` kind and its creation lists carry no `steps`: both compile to empty.

import type {
  CommandDef, CommandSetDef, CrateDef, FactionDef, OclDef, OclStep, PlayerEffectChange, PlayerEffectsDef, PurchaseSetDef, ScienceDef, SpecialPowerDef, UpgradeDef, VeterancyLevel, WeaponSlot,
} from '../contracts';
import { canonicalSpecialPower } from '@threat-command/packs/sim';
import { degPerSecToRadPerTick, degToRad, msToTicks, percentToMultiplier } from './units';

export interface UpgradeInput { id: string; type: 'player' | 'object'; cost: { money: number; buildTimeSec: number }; builtin?: boolean; playerEffects?: PlayerEffectsDef }
export interface ScienceInput {
  id: string; prerequisites?: readonly string[]; purchaseCost?: number; grantable?: boolean; excludes?: readonly string[];
  // 2050 generals: optional grants (absent in Zero Hour packs)
  grantsUpgrades?: readonly string[]; grantsSciences?: readonly string[];
}
export interface CommandSetInput { id: string; slots: readonly { slot: number; command: string }[] }
export interface CommandInput {
  id: string;
  action: string;
  object?: string | null;
  upgrade?: string | null;
  specialPower?: string | null;
  sciences?: readonly string[];
  weaponSlot?: WeaponSlot | null;
  options?: readonly string[];
}
/** A `specialPowers` entry as a gen.rules/3 or /4 pack holds it (structural subset of `SpecialPowerEntryV4`); the v4 keys are absent in a v3 pack and default to 0 / false. */
export interface SpecialPowerInput {
  id: string; power?: string; reloadMs?: number; requiredScience?: string | null; publicTimer?: boolean; sharedSyncedTimer?: boolean;
  detectionTimeMs?: number; viewObjectDurationMs?: number; viewObjectRange?: number; radiusCursorRadius?: number; shortcutPower?: boolean;
}
export interface CrateInput {
  id: string;
  creationChance: number;
  veterancyLevel?: VeterancyLevel | null;
  killedByType?: readonly string[];
  killerScience?: string | null;
  ownedByMaker?: boolean;
  crates: readonly { object: string; weight: number }[];
}
export interface FactionInput {
  id: string;
  side?: string;
  playable?: boolean;
  startMoney?: number;
  startingBuilding?: string | null;
  startingUnits?: readonly string[];
  intrinsicSciences?: readonly string[];
  // gen.rules/4
  purchaseScienceSets?: readonly { rank: number; commandSet: string }[];
  powerShortcutSet?: string | null;
  // 2050: optional tiers of the brown-out (docs/components/power-upkeep.md)
  brownoutTiers?: { fireDeficit: number; offlineDeficit: number };
  // 2050: optional rank table of its own (otherwise the ruleset's `gameData.ranks`)
  ranks?: readonly { level: number; skillPointsNeeded: number; sciencesGranted: readonly string[]; sciencePurchasePointsGranted: number }[];
  // 2050 generals: optional, each with its own ladder
  generals?: readonly { id: string; label?: string; upgrade: string; purchaseScienceSets?: readonly { rank: number; commandSet: string }[] }[];
}
type StepInput = { kind: string; [field: string]: unknown };
export interface OclInput { id: string; steps?: readonly StepInput[] }

function byId<I extends { id: string }, O>(list: readonly I[] | undefined, make: (e: I) => O): Map<string, O> {
  return new Map((list ?? []).map((e) => [e.id, make(e)] as const));
}

const compileChanges = (list: readonly PlayerEffectChange[]): PlayerEffectChange[] => list.map((c) => ({
  ...(c.kinds !== undefined ? { kinds: [...c.kinds] } : {}), ...(c.objects !== undefined ? { objects: [...c.objects] } : {}), percent: c.percent,
}));

/** A copy of a player upgrade's `playerEffects` (2050): only the parts the pack wrote. */
function compilePlayerEffects(e: PlayerEffectsDef): PlayerEffectsDef {
  return {
    ...(e.cost !== undefined ? { cost: compileChanges(e.cost) } : {}),
    ...(e.buildTime !== undefined ? { buildTime: compileChanges(e.buildTime) } : {}),
    ...(e.quantity !== undefined ? { quantity: e.quantity.map((q) => ({ object: q.object, quantity: q.quantity })) } : {}),
    ...(e.factors !== undefined ? { factors: { ...e.factors } } : {}),
  };
}

export function compileUpgrades(list: readonly UpgradeInput[] | undefined): Map<string, UpgradeDef> {
  return byId(list, (u): UpgradeDef => ({
    id: u.id, type: u.type, cost: { money: u.cost.money, buildTimeSec: u.cost.buildTimeSec }, builtin: u.builtin === true,
    ...(u.playerEffects !== undefined ? { playerEffects: compilePlayerEffects(u.playerEffects) } : {}),
  }));
}

export function compileSciences(list: readonly ScienceInput[] | undefined): Map<string, ScienceDef> {
  return byId(list, (s): ScienceDef => ({
    id: s.id, prerequisites: [...(s.prerequisites ?? [])], purchaseCost: s.purchaseCost ?? 0, grantable: s.grantable === true, excludes: [...(s.excludes ?? [])],
    ...(s.grantsUpgrades !== undefined ? { grantsUpgrades: [...s.grantsUpgrades] } : {}),
    ...(s.grantsSciences !== undefined ? { grantsSciences: [...s.grantsSciences] } : {}),
  }));
}

export function compileCommandSets(list: readonly CommandSetInput[] | undefined): Map<string, CommandSetDef> {
  return byId(list, (c): CommandSetDef => ({ id: c.id, slots: c.slots.map((s) => ({ slot: s.slot, command: s.command })) }));
}

export function compileCommands(list: readonly CommandInput[] | undefined): Map<string, CommandDef> {
  return byId(list, (c): CommandDef => ({
    id: c.id,
    action: c.action,
    object: c.object ?? null,
    upgrade: c.upgrade ?? null,
    specialPower: c.specialPower ?? null,
    sciences: [...(c.sciences ?? [])],
    weaponSlot: c.weaponSlot ?? null,
    options: [...(c.options ?? [])],
  }));
}

export function compileCrates(list: readonly CrateInput[] | undefined): Map<string, CrateDef> {
  return byId(list, (c): CrateDef => ({
    id: c.id,
    creationChance: c.creationChance,
    veterancyLevel: c.veterancyLevel ?? null,
    killedByType: [...(c.killedByType ?? [])],
    killerScience: c.killerScience ?? null,
    ownedByMaker: c.ownedByMaker === true,
    crates: c.crates.map((x) => ({ object: x.object, weight: x.weight })),
  }));
}

export function compileFactions(list: readonly FactionInput[] | undefined): Map<string, FactionDef> {
  return byId(list, (f): FactionDef => ({
    id: f.id,
    side: f.side ?? '',
    playable: f.playable === true,
    startMoney: f.startMoney ?? 0,
    startingBuilding: f.startingBuilding ?? null,
    startingUnits: [...(f.startingUnits ?? [])],
    intrinsicSciences: [...(f.intrinsicSciences ?? [])],
    purchaseScienceSets: compilePurchaseSets(f.purchaseScienceSets),
    powerShortcutSet: f.powerShortcutSet ?? null,
    ...(f.brownoutTiers === undefined ? {} : { brownoutTiers: { fireDeficit: f.brownoutTiers.fireDeficit, offlineDeficit: f.brownoutTiers.offlineDeficit } }),
    // written only for a faction that states its own rank table, so every other faction compiles to the object it always did
    ...(f.ranks === undefined ? {} : { ranks: f.ranks.map((r) => ({ level: r.level, skillPointsNeeded: r.skillPointsNeeded, sciencesGranted: [...r.sciencesGranted], sciencePurchasePointsGranted: r.sciencePurchasePointsGranted })) }),
    // written only for a faction that has generals, so every other faction compiles to the object it always did
    ...(f.generals === undefined || f.generals.length === 0 ? {} : { generals: f.generals.map((g) => ({ id: g.id, label: g.label ?? g.id, upgrade: g.upgrade, purchaseScienceSets: compilePurchaseSets(g.purchaseScienceSets) })) }),
  }));
}

/** The purchase sets of a ladder; a rank outside 1 to 5 is dropped. */
function compilePurchaseSets(list: readonly { rank: number; commandSet: string }[] | undefined): PurchaseSetDef[] {
  return (list ?? []).filter((s): s is PurchaseSetDef => s.rank >= 1 && s.rank <= 5 && Number.isInteger(s.rank)).map((s) => ({ rank: s.rank, commandSet: s.commandSet }));
}

/** Special power templates (Milestone 6b): `ReloadTime` and friends in ms become ticks, the rest is carried. A gen.rules/3 entry lacks the v4 keys: 0 / false. */
export function compileSpecialPowers(list: readonly SpecialPowerInput[] | undefined): Map<string, SpecialPowerDef> {
  return byId(list, (p): SpecialPowerDef => ({
    id: p.id,
    power: canonicalSpecialPower(p.power ?? ''), // a gen.rules/6 ruleset may write the neutral kind (packs simAliases.ts)
    reloadTicks: msToTicks(p.reloadMs ?? 0),
    requiredScience: p.requiredScience ?? null,
    publicTimer: p.publicTimer === true,
    sharedSynced: p.sharedSyncedTimer === true,
    detectionTicks: msToTicks(p.detectionTimeMs ?? 0),
    viewObjectTicks: msToTicks(p.viewObjectDurationMs ?? 0),
    viewObjectRange: p.viewObjectRange ?? 0,
    radiusCursorRadius: p.radiusCursorRadius ?? 0,
    shortcut: p.shortcutPower === true,
  }));
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const bool = (v: unknown): boolean => v === true;
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const vec = (v: unknown): { x: number; y: number; z: number } => {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return { x: num(o.x, 0), y: num(o.y, 0), z: num(o.z, 0) };
};

const forceOf = (s: StepInput): Record<string, unknown> => (typeof s.force === 'object' && s.force !== null ? (s.force as Record<string, unknown>) : {});
const formationOf = (s: StepInput): Record<string, unknown> => (typeof s.formation === 'object' && s.formation !== null ? (s.formation as Record<string, unknown>) : {});
/** A spin rate in degrees per second to radians per tick; the file's -1 ("not given") stays -1. */
const rate = (v: unknown): number => (typeof v === 'number' && v >= 0 ? degPerSecToRadPerTick(v) : -1);

function compileStep(s: StepInput): OclStep | null {
  switch (s.kind) {
    case 'createObject':
      return {
        kind: 'createObject',
        objects: strs(s.objects),
        count: num(s.count, 1),
        disposition: strs(s.disposition),
        dispositionIntensity: num(s.dispositionIntensity, 0),
        offset: vec(s.offset),
        minHealthFraction: percentToMultiplier(num(s.minHealthPercent, 100)),
        maxHealthFraction: percentToMultiplier(num(s.maxHealthPercent, 100)),
        minLifetimeTicks: msToTicks(num(s.minLifetimeMs, 0)),
        maxLifetimeTicks: msToTicks(num(s.maxLifetimeMs, 0)),
        containInsideSourceObject: bool(s.containInsideSourceObject),
        inheritsVeterancy: bool(s.inheritsVeterancy),
        skipIfSignificantlyAirborne: bool(s.skipIfSignificantlyAirborne),
        requiresLivePlayer: bool(s.requiresLivePlayer),
        preserveLayer: bool(s.preserveLayer),
        invulnerableTicks: msToTicks(num(s.invulnerableTimeMs, 0)),
        spreadFormation: bool(s.spreadFormation),
        force: {
          minMagnitude: num(forceOf(s).minMagnitude, 0), maxMagnitude: num(forceOf(s).maxMagnitude, 0),
          minPitchRad: degToRad(num(forceOf(s).minPitchDeg, 0)), maxPitchRad: degToRad(num(forceOf(s).maxPitchDeg, 0)),
        },
        spinRate: rate(s.spinRateDegPerSec),
        yawRate: rate(s.yawRateDegPerSec),
        rollRate: rate(s.rollRateDegPerSec),
        pitchRate: rate(s.pitchRateDegPerSec),
        orientInForceDirection: bool(s.orientInForceDirection),
        formation: { minDistanceA: num(formationOf(s).minDistanceA, 0), minDistanceB: num(formationOf(s).minDistanceB, 0), maxDistance: num(formationOf(s).maxDistance, 0) },
        putInContainer: typeof s.putInContainer === 'string' ? s.putInContainer : null,
        ignorePrimaryObstacle: bool(s.ignorePrimaryObstacle),
        diesOnBadLand: bool(s.diesOnBadLand),
      };
    case 'fireWeapon':
      return { kind: 'fireWeapon', weapon: String(s.weapon ?? '') };
    case 'applyRandomForce':
      return {
        kind: 'applyRandomForce', spinRate: num(s.spinRate, 0), minForce: num(s.minForce, 0), maxForce: num(s.maxForce, 0),
        minPitchRad: degToRad(num(s.minPitchDeg, 0)), maxPitchRad: degToRad(num(s.maxPitchDeg, 0)),
      };
    case 'attack':
      return { kind: 'attack', numberOfShots: num(s.numberOfShots, 1), weaponSlot: (s.weaponSlot as WeaponSlot | undefined) ?? 'primary', deliveryDecalRadius: num(s.deliveryDecalRadius, 0) };
    case 'deliverPayload': {
      const payload = Array.isArray(s.payload) ? (s.payload as unknown[]) : [];
      const slot = s.strafingWeaponSlot;
      return {
        kind: 'deliverPayload',
        transport: typeof s.transport === 'string' ? s.transport : null,
        startAtPreferredHeight: s.startAtPreferredHeight !== false,
        startAtMaxSpeed: bool(s.startAtMaxSpeed),
        formationSize: num(s.formationSize, 1),
        formationSpacing: num(s.formationSpacing, 25),
        weaponConvergenceFactor: num(s.weaponConvergenceFactor, 0),
        weaponErrorRadius: num(s.weaponErrorRadius, 0),
        delayDeliveryMaxTicks: msToTicks(num(s.delayDeliveryMaxMs, 0)),
        payload: payload.map((p) => {
          const o = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>;
          return { object: String(o.object ?? ''), count: num(o.count, 1) };
        }),
        deliveryDistance: num(s.deliveryDistance, 0),
        preOpenDistance: num(s.preOpenDistance, 0),
        maxAttempts: num(s.maxAttempts, 1),
        dropDelayTicks: msToTicks(num(s.dropDelayMs, 0)),
        dropOffset: vec(s.dropOffset),
        dropVariance: vec(s.dropVariance),
        inheritTransportVelocity: bool(s.inheritTransportVelocity),
        exitPitchRatePerTick: degPerSecToRadPerTick(num(s.exitPitchRateDegPerSec, 0)),
        parachuteDirectly: bool(s.parachuteDirectly),
        visibleItemsDroppedPerInterval: num(s.visibleItemsDroppedPerInterval, 0),
        visibleNumBones: num(s.visibleNumBones, 0),
        visiblePayloadTemplateName: typeof s.visiblePayloadTemplateName === 'string' ? s.visiblePayloadTemplateName : null,
        visiblePayloadWeaponTemplate: typeof s.visiblePayloadWeaponTemplate === 'string' ? s.visiblePayloadWeaponTemplate : null,
        selfDestructObject: bool(s.selfDestructObject),
        fireWeapon: bool(s.fireWeapon),
        diveStartDistance: num(s.diveStartDistance, 0),
        diveEndDistance: num(s.diveEndDistance, 0),
        strafingWeaponSlot: slot === 'primary' || slot === 'secondary' || slot === 'tertiary' ? slot : null,
        strafeLength: num(s.strafeLength, 0),
        putInContainer: typeof s.putInContainer === 'string' ? s.putInContainer : null,
      };
    }
    default:
      return null; // a step kind this sim does not know is ignored, like an unported component
  }
}

export function compileOcls(list: readonly OclInput[] | undefined): Map<string, OclDef> {
  return byId(list, (o): OclDef => ({ id: o.id, steps: (o.steps ?? []).map(compileStep).filter((s): s is OclStep => s !== null) }));
}
