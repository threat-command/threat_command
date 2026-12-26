// Ruleset entries to runtime definitions (plan 5.10). The input types are structural subsets of the ruleset entries
// (`gen.rules/0` and `/1`), so a v0 or v1 pack loaded from JSON can be passed straight in. `unmapped` blocks are never
// read: the sim only sees native fields (principle 2). Extra native fields a v1 entry carries beyond the known ones
// go into `native` after unit conversion by name suffix (`convertUnits`).

import type { SimComponentSpec } from '@threat-command/packs/sim';
import { canonicalComponentType } from '@threat-command/packs/sim';
import type { ArmorDef, ArmorSetDef, DockGeometryDef, Geometry, Layer, LocomotorDef, LocomotorSetDef, ParkingDef, PrerequisiteDef, TemplateDef, Vec3, WeaponDef, WeaponSetDef, WeaponSlot } from '../contracts';
import { buildTimeToTicks, convertUnits, msToTicks, percentToMultiplier, perSec2ToPerTick2, perSecToPerTick, degPerSecToRadPerTick } from './units';

export interface ComponentInput { key: string; type: string; config?: Record<string, unknown> }

export interface ObjectInput {
  id: string;
  kinds?: readonly string[];
  geometry?: { shape: 'sphere' | 'cylinder' | 'box'; majorRadius: number; minorRadius: number; height: number };
  /** `range` is the sight range; Milestone 6 adds the shroud-clearing and reveal-to-all ranges (absent = 0) and the crush levels. */
  vision?: { range: number; shroudClearRange?: number; revealToAllRange?: number };
  crush?: { crusherLevel: number; crushableLevel: number };
  experience?: { value: readonly number[]; required: readonly number[]; trainable: boolean };
  /** v1 `cost` (money, seconds, refund). */
  cost?: { buildTimeSec: number; money?: number; refund?: number };
  // Economy fields: v1 natives (`buildable` .. `transportSlots`) and the v2 natives lifted out of `unmapped` (plan 7 item 2). All optional; absent = the template constructor's default.
  buildable?: 'yes' | 'ignorePrerequisites' | 'no' | 'aiOnly';
  prerequisites?: readonly PrerequisiteDef[];
  commandSet?: string | null;
  energy?: { production: number; bonus: number };
  transportSlots?: number;
  buildCompletion?: 'appearsAtRallyPoint' | 'placedByPlayer';
  isPrerequisite?: boolean;
  isForbidden?: boolean;
  isBridge?: boolean;
  maxSimultaneousOfType?: number;
  maxSimultaneousBySuperweaponRule?: boolean;
  maxSimultaneousLinkKey?: string | null;
  factoryExitWidth?: number;
  factoryExtraBibWidth?: number;
  skillPointValue?: readonly number[] | null;
  fence?: { width: number; xOffset: number } | null;
  enterGuard?: boolean;
  hijackGuard?: boolean;
  /** GLA milestone: the templates a creation of this one is drawn from (EA `BuildVariations`); absent or empty = none. */
  buildVariations?: readonly string[];
  /** GLA milestone: the template this one was reskinned from (EA `ObjectReskin`), when the ruleset records it. */
  reskinnedFrom?: string | null;
  armorSets?: readonly { key: string; conditions: readonly string[]; armor: string | null }[];
  weaponSets?: readonly { key: string; conditions: readonly string[]; weapons: readonly { slot: WeaponSlot; ref: string }[]; shareReloadTime?: boolean; lockSharedAcrossSets?: boolean }[];
  locomotorSets?: readonly { set: string; refs: readonly string[] }[];
  components?: readonly ComponentInput[];
}

export interface WeaponInput {
  id: string;
  damage: { primary: number; primaryRadius: number; secondary: number; secondaryRadius: number; type: string; deathType: string };
  range: number;
  minRange?: number;
  projectile?: string | null;
  projectileSpeed?: number;
  delayBetweenShotsMs: { min: number; max: number };
  clipSize?: number;
  clipReloadMs?: number;
  autoReload?: 'yes' | 'no' | 'returnToBase';
  preAttackDelayMs?: number;
  preAttackType?: 'perShot' | 'perAttack' | 'perClip';
  radiusDamageAffects?: readonly string[];
  targets?: readonly string[];
  bonuses?: readonly { condition: string; field: string; percent: number }[];
  [extra: string]: unknown;
}

export interface ArmorInput { id: string; damagePercent: Readonly<Record<string, number>> }

export interface LocomotorInput {
  id: string;
  surfaces: readonly string[];
  speed: number;
  speedDamaged?: number;
  minSpeed?: number;
  minTurnSpeed?: number;
  acceleration?: number;
  accelerationDamaged?: number;
  braking?: number;
  lift?: number;
  liftDamaged?: number;
  turnRateDegPerSec?: number;
  turnRateDamagedDegPerSec?: number;
  preferredHeight?: number;
  appearance?: string;
  zAxis?: string;
  [extra: string]: unknown;
}

const DEFAULT_GEOMETRY: Geometry = { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 };

export function layerOf(kinds: readonly string[]): Layer {
  return kinds.includes('aircraft') ? 'air' : 'ground';
}

export function compileTemplate(input: ObjectInput, index: number): TemplateDef {
  const kinds = [...(input.kinds ?? [])];
  const g = input.geometry;
  const geometry: Geometry = g === undefined ? { ...DEFAULT_GEOMETRY } : { shape: g.shape, majorRadius: g.majorRadius, minorRadius: g.minorRadius, height: g.height };
  const components: SimComponentSpec[] = (input.components ?? []).map((c) => ({
    type: canonicalComponentType(c.type), // a gen.rules/6 ruleset may write the neutral name (packs simAliases.ts)
    key: c.key,
    config: convertUnits(c.config ?? {}) as SimComponentSpec['config'],
  }));
  const armorSets: ArmorSetDef[] = (input.armorSets ?? []).map((s) => ({ key: s.key, conditions: [...s.conditions], armor: s.armor }));
  const weaponSets: WeaponSetDef[] = (input.weaponSets ?? []).map((s) => ({
    key: s.key,
    conditions: [...s.conditions],
    weapons: s.weapons.map((w) => ({ slot: w.slot, ref: w.ref })),
    shareReloadTime: s.shareReloadTime === true,
    lockSharedAcrossSets: s.lockSharedAcrossSets === true,
  }));
  const locomotorSets: LocomotorSetDef[] = (input.locomotorSets ?? []).map((s) => ({ set: s.set, refs: [...s.refs] }));
  const exp = input.experience;
  return {
    id: input.id,
    index,
    kinds,
    geometry,
    layer: layerOf(kinds),
    components,
    armorSets,
    weaponSets,
    locomotorSets,
    visionRange: input.vision?.range ?? 0,
    experience: exp === undefined ? { value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false } : { value: [...exp.value], required: [...exp.required], trainable: exp.trainable },
    cost: { money: input.cost?.money ?? 0, buildTimeSec: input.cost?.buildTimeSec ?? 0, refund: input.cost?.refund ?? 0 },
    buildable: input.buildable ?? 'no',
    prerequisites: (input.prerequisites ?? []).map((p): PrerequisiteDef => ('science' in p ? { science: p.science } : 'upgrade' in p ? { upgrade: p.upgrade } : 'withoutUpgrade' in p ? { withoutUpgrade: p.withoutUpgrade } : { anyOfObjects: [...p.anyOfObjects] })),
    commandSet: input.commandSet ?? null,
    energy: { production: input.energy?.production ?? 0, bonus: input.energy?.bonus ?? 0 },
    buildCompletion: input.buildCompletion ?? 'placedByPlayer',
    isPrerequisite: input.isPrerequisite ?? false,
    isForbidden: input.isForbidden ?? false,
    isBridge: input.isBridge ?? false,
    maxSimultaneousOfType: input.maxSimultaneousOfType ?? 0,
    maxSimultaneousBySuperweaponRule: input.maxSimultaneousBySuperweaponRule ?? false,
    maxSimultaneousLinkKey: input.maxSimultaneousLinkKey ?? null,
    factoryExitWidth: input.factoryExitWidth ?? 0,
    factoryExtraBibWidth: input.factoryExtraBibWidth ?? 0,
    transportSlots: input.transportSlots ?? 0,
    skillPointValue: input.skillPointValue === undefined || input.skillPointValue === null ? null : [...input.skillPointValue],
    fence: input.fence === undefined || input.fence === null ? null : { width: input.fence.width, xOffset: input.fence.xOffset },
    enterGuard: input.enterGuard ?? false,
    hijackGuard: input.hijackGuard ?? false,
    dock: dockOf(components),
    parking: parkingOf(components),
    // EA: a ShroudClearingRange that is absent (the -1 sentinel) takes VisionRange (Object.cpp:296). The importer always writes both; hand-built content may give only `range`.
    shroudClearRange: input.vision?.shroudClearRange ?? input.vision?.range ?? 0,
    revealToAllRange: input.vision?.revealToAllRange ?? 0,
    ...(input.crush === undefined ? {} : { crush: { crusherLevel: input.crush.crusherLevel, crushableLevel: input.crush.crushableLevel } }),
    ...(input.buildVariations === undefined || input.buildVariations.length === 0 ? {} : { buildVariations: [...input.buildVariations] }),
    ...(input.reskinnedFrom === undefined || input.reskinnedFrom === null ? {} : { reskinnedFrom: input.reskinnedFrom }),
  };
}

/** The geometry of the first `parkingPlace` component (already converted: `healAmountPerSec` is `healAmountPerTick`), or null. Milestone 6. */
function parkingOf(components: readonly SimComponentSpec[]): ParkingDef | null {
  // A gen.rules/2 pack names the module with an empty config (no mapper existed): that is "no geometry", not a zero-slot airfield.
  const c = components.find((x) => x.type === 'parkingPlace' && Array.isArray((x.config as { slots?: unknown } | undefined)?.slots));
  if (c === undefined) return null;
  const k = c.config as unknown as {
    numRows: number; numCols: number; hasRunways: boolean; approachHeight: number; landingDeckHeightOffset: number; healAmountPerTick: number;
    heliPad: Vec3 | null; runways: readonly { start: Vec3; end: Vec3 }[]; slots: readonly { hangar: Vec3; parking: Vec3; prep: Vec3; runway: number }[];
    refillStation?: boolean; capacity?: number; deckHeight?: number; approachDist?: number; padFlight?: { clearHeight: number };
  };
  const p = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
  return {
    rows: k.numRows,
    cols: k.numCols,
    hasRunways: k.hasRunways,
    approachHeight: k.approachHeight,
    landingDeckHeightOffset: k.landingDeckHeightOffset,
    healPerTick: k.healAmountPerTick,
    heliPad: k.heliPad === null || k.heliPad === undefined ? null : p(k.heliPad),
    runways: (k.runways ?? []).map((r) => ({ start: p(r.start), end: p(r.end) })),
    slots: (k.slots ?? []).map((s) => ({ hangar: p(s.hangar), parking: p(s.parking), prep: p(s.prep), runway: s.runway })),
    ...(k.refillStation === true ? { refillStation: true } : {}),
    ...(typeof k.capacity === 'number' && Number.isFinite(k.capacity) && k.capacity > 0 ? { capacity: Math.floor(k.capacity) } : {}),
    ...(typeof k.deckHeight === 'number' && k.deckHeight !== 0 ? { deckHeight: k.deckHeight } : {}),
    ...(typeof k.approachDist === 'number' && k.approachDist > 0 ? { approachDist: k.approachDist } : {}),
    ...(typeof k.padFlight?.clearHeight === 'number' && k.padFlight.clearHeight > 0 ? { padFlight: { clearHeight: k.padFlight.clearHeight } } : {}),
  };
}

const v3 = (p: { x: number; y: number; z: number } | null | undefined): Vec3 | null => (p === null || p === undefined ? null : { x: p.x, y: p.y, z: p.z });

/** The geometry of the first `dock.*` component with bones (a convenience copy of its config), or null. */
function dockOf(components: readonly SimComponentSpec[]): DockGeometryDef | null {
  for (const c of components) {
    if (!c.type.startsWith('dock.')) continue;
    const g = (c.config as { geometry?: { start: Vec3 | null; action: Vec3 | null; end: Vec3 | null; waiting: readonly Vec3[] } | null } | null)?.geometry;
    if (g === undefined || g === null) continue;
    return { start: v3(g.start), action: v3(g.action), end: v3(g.end), waiting: g.waiting.map((w) => ({ x: w.x, y: w.y, z: w.z })) };
  }
  return null;
}

const WEAPON_KNOWN = new Set([
  'id', 'damage', 'range', 'minRange', 'projectile', 'projectileSpeed', 'delayBetweenShotsMs', 'clipSize', 'clipReloadMs', 'autoReload',
  'preAttackDelayMs', 'preAttackType', 'radiusDamageAffects', 'targets', 'bonuses', 'unmapped',
]);

export function compileWeapon(w: WeaponInput): WeaponDef {
  const extra: Record<string, unknown> = {};
  for (const key of Object.keys(w).sort()) if (!WEAPON_KNOWN.has(key)) extra[key] = w[key];
  return {
    id: w.id,
    primaryDamage: w.damage.primary,
    primaryRadius: w.damage.primaryRadius,
    secondaryDamage: w.damage.secondary,
    secondaryRadius: w.damage.secondaryRadius,
    damageType: w.damage.type,
    deathType: w.damage.deathType,
    range: w.range,
    minRange: w.minRange ?? 0,
    projectile: w.projectile ?? null,
    projectileSpeed: perSecToPerTick(w.projectileSpeed ?? 999999),
    delayMinTicks: msToTicks(w.delayBetweenShotsMs.min),
    delayMaxTicks: msToTicks(w.delayBetweenShotsMs.max),
    clipSize: w.clipSize ?? 0,
    clipReloadTicks: msToTicks(w.clipReloadMs ?? 0),
    autoReload: w.autoReload ?? 'yes',
    preAttackDelayTicks: msToTicks(w.preAttackDelayMs ?? 0),
    preAttackType: w.preAttackType ?? 'perShot',
    radiusDamageAffects: [...(w.radiusDamageAffects ?? ['allies', 'enemies', 'neutrals'])],
    targets: [...(w.targets ?? ['ground'])],
    bonuses: (w.bonuses ?? []).map((b) => ({ condition: b.condition, field: b.field, multiplier: percentToMultiplier(b.percent) })),
    native: convertUnits(extra) as Record<string, unknown>,
  };
}

export function compileArmor(a: ArmorInput): ArmorDef {
  const multiplier: Record<string, number> = {};
  for (const type of Object.keys(a.damagePercent).sort()) multiplier[type] = percentToMultiplier(a.damagePercent[type] as number);
  return { id: a.id, multiplier };
}

const LOCOMOTOR_KNOWN = new Set([
  'id', 'surfaces', 'speed', 'speedDamaged', 'minSpeed', 'minTurnSpeed', 'acceleration', 'accelerationDamaged', 'braking', 'lift', 'liftDamaged',
  'turnRateDegPerSec', 'turnRateDamagedDegPerSec', 'preferredHeight', 'appearance', 'zAxis', 'unmapped',
]);

export function compileLocomotor(l: LocomotorInput): LocomotorDef {
  const extra: Record<string, unknown> = {};
  for (const key of Object.keys(l).sort()) if (!LOCOMOTOR_KNOWN.has(key)) extra[key] = l[key];
  const speed = l.speed;
  const accel = l.acceleration ?? 0;
  const lift = l.lift ?? 0;
  const turn = l.turnRateDegPerSec ?? 0;
  return {
    id: l.id,
    surfaces: [...l.surfaces],
    speed: perSecToPerTick(speed),
    speedDamaged: perSecToPerTick(l.speedDamaged ?? speed),
    minSpeed: perSecToPerTick(l.minSpeed ?? 0),
    minTurnSpeed: perSecToPerTick(l.minTurnSpeed ?? 0),
    acceleration: perSec2ToPerTick2(accel),
    accelerationDamaged: perSec2ToPerTick2(l.accelerationDamaged ?? accel),
    braking: perSec2ToPerTick2(l.braking ?? 99999),
    lift: perSec2ToPerTick2(lift),
    liftDamaged: perSec2ToPerTick2(l.liftDamaged ?? lift),
    turnRate: degPerSecToRadPerTick(turn),
    turnRateDamaged: degPerSecToRadPerTick(l.turnRateDamagedDegPerSec ?? turn),
    preferredHeight: l.preferredHeight ?? 0,
    appearance: l.appearance ?? 'other',
    zAxis: l.zAxis ?? 'noZMotiveForce',
    native: convertUnits(extra) as Record<string, unknown>,
  };
}

/** Build time of an object in frames (`buildTimeToTicks`), for the M5 production code. */
export function buildFrames(input: ObjectInput): number {
  return buildTimeToTicks(input.cost?.buildTimeSec ?? 1);
}
