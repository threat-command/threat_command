// Fills a hand-written ruleset (the fixture's sparse `RulesetInput` entries) out to the complete shape of a gen.rules/6 file: every key the validator requires, defaulted by its type. The
// defaults are the neutral ones (empty list, null, 0, false, the first enum value); an id the entry has no honest default for is derived from its neighbours by `deriveObject`.
import { ENTRY_SHAPE_V6, FIELDS, RULES_SCHEMA_V6, SHAPES } from '@threat-command/packs';
import type { RulesKindV6 } from '@threat-command/packs';
import {
  COMPONENT_CONFIG_DESCRIPTORS, COMPONENT_CONFIG_DESCRIPTORS_M3B, COMPONENT_CONFIG_DESCRIPTORS_U2050, COMPONENT_CONFIG_DESCRIPTORS_V2, COMPONENT_CONFIG_DESCRIPTORS_V3, COMPONENT_CONFIG_DESCRIPTORS_V4, COMPONENT_CONFIG_DESCRIPTORS_V5,
  isSimComponentType, isSimComponentTypeM3b, isSimComponentTypeU2050, isSimComponentTypeV2, isSimComponentTypeV3, isSimComponentTypeV4, isSimComponentTypeV5,
} from '@threat-command/packs/sim';
import type { Desc } from '@threat-command/packs/sim';

type Rec = Record<string, unknown>;
type Field = NonNullable<(typeof FIELDS)[keyof typeof FIELDS]>[string];
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function defaultOf(f: Field): unknown {
  switch (f.t) {
    case 'str': return '';
    case 'num': case 'int': return f.t === 'int' && f.min !== undefined ? f.min : 0;
    case 'bool': return false;
    case 'enum': return f.values[0];
    case 'literal': return f.value;
    case 'nullable': return null;
    case 'array': return f.length === undefined ? [] : Array.from({ length: f.length }, () => defaultOf(f.of as Field));
    case 'obj': return fillShape(f.shape, {});
    case 'recordNum': case 'recordJson': return {};
    case 'unmapped': return [];
    default: return undefined;
  }
}

/** The key a shape's field belongs to, filled for the value given (nested objects and lists are completed too). */
function fillValue(f: Field, v: unknown): unknown {
  if (f.t === 'obj' && isRec(v)) return fillShape(f.shape, v);
  if (f.t === 'recordNum' && isRec(v)) return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))); // the validator wants the keys in UTF-16 order
  if (f.t === 'nullable' && v !== null && v !== undefined) return fillValue(f.of as Field, v);
  if (f.t === 'array' && Array.isArray(v)) return v.map((x) => fillValue(f.of as Field, x));
  if (f.t === 'tagged' && isRec(v)) {
    const shape = f.shapes[String(v[f.tag])];
    return shape === undefined ? v : fillShape(shape, v);
  }
  return v;
}

/** `v` with every required key of the shape present (the order of the shape's own key list, which is the order a fresh import writes). */
export function fillShape(shape: keyof typeof SHAPES, v: Rec): Rec {
  const fields: Record<string, unknown> = FIELDS[shape as keyof typeof FIELDS] ?? {};
  const out: Rec = {};
  for (const key of [...(SHAPES[shape].required as readonly string[]), ...(SHAPES[shape].optional as readonly string[])]) {
    const f = fields[key] as Field | undefined;
    if (f === undefined) { if (key in v) out[key] = v[key]; continue; }
    if (key in v && v[key] !== undefined) out[key] = fillValue(f, v[key]);
    else if ((SHAPES[shape].required as readonly string[]).includes(key)) out[key] = defaultOf(f);
  }
  for (const key of Object.keys(v)) if (!(key in out)) out[key] = v[key]; // keys the shape does not list are kept; the validator names them
  return out;
}

/** The descriptor of a component type, from whichever schema step defined it (the order the validator tries them in). */
function descriptorOf(type: string): Desc | undefined {
  if (isSimComponentTypeV5(type)) return COMPONENT_CONFIG_DESCRIPTORS_V5[type];
  if (isSimComponentTypeM3b(type)) return COMPONENT_CONFIG_DESCRIPTORS_M3B[type];
  if (isSimComponentTypeU2050(type)) return COMPONENT_CONFIG_DESCRIPTORS_U2050[type];
  if (isSimComponentTypeV4(type)) return COMPONENT_CONFIG_DESCRIPTORS_V4[type];
  if (isSimComponentTypeV3(type)) return COMPONENT_CONFIG_DESCRIPTORS_V3[type];
  if (isSimComponentTypeV2(type)) return COMPONENT_CONFIG_DESCRIPTORS_V2[type];
  return isSimComponentType(type) ? COMPONENT_CONFIG_DESCRIPTORS[type] : undefined;
}

/** Every damage type of EA's `ALL` die filter: what a die module with no `DeathTypes` key listens to. */
const ALL_DEATH_TYPES = [
  'normal', 'none', 'crushed', 'burned', 'exploded', 'poisoned', 'toppled', 'flooded', 'suicided', 'lasered', 'detonated', 'splatted', 'poisonedBeta', 'extra2', 'extra3', 'extra4', 'extra5',
  'extra6', 'extra7', 'extra8', 'poisonedGamma',
];

/**
 * What a component whose fixture config names nothing means. A body that moves needs a mass: zero is not "no value" for the physics, it divides. These are the values every
 * ruleset of a real game states (the constructor defaults of a physics module), in the ruleset's units.
 */
const COMPONENT_DEFAULTS: Readonly<Record<string, Rec>> = {
  physics: {
    mass: 1, shockMaxYaw: 0.05, shockMaxPitch: 0.025, shockMaxRoll: 0.025, forwardFrictionPerSec: 4.5, lateralFrictionPerSec: 4.5, zFrictionPerSec: 24, allowCollideForce: true,
    minFallHeightForDamage: 40, fallHeightDamageFactor: 1, pitchRollYawFactor: 2,
  },
};

/** A component config completed from its descriptor: a missing property is the neutral value of its type; a die filter that names nothing listens to everything (the fixture's meaning). */
function fillConfig(d: Desc, v: unknown, path = ''): unknown {
  switch (d.k) {
    case 'num': return typeof v === 'number' ? v : 0;
    case 'bool': return typeof v === 'boolean' ? v : false;
    case 'str': return typeof v === 'string' ? v : '';
    case 'enum': return typeof v === 'string' ? v : d.values[0];
    case 'nullable': return v === null || v === undefined ? null : fillConfig(d.of, v, path);
    case 'arr': return Array.isArray(v) ? v.map((x) => fillConfig(d.of, x, path)) : [];
    case 'obj': {
      const src = isRec(v) ? v : {};
      const out: Rec = {};
      for (const [key, prop] of Object.entries(d.props)) {
        const given = src[key];
        if (given === undefined && (d.optional ?? []).includes(key)) continue;
        out[key] = key === 'deathTypes' && given === undefined ? ALL_DEATH_TYPES : key === 'veterancyLevels' && given === undefined ? ['regular', 'veteran', 'elite', 'heroic'] : fillConfig(prop, given, `${path}.${key}`);
      }
      // a key the descriptor does not list is dropped: the fixture carries a few the sim never reads from a ruleset file
      return out;
    }
  }
}

function fillComponents(e: Rec): Rec {
  const components = Array.isArray(e.components) ? (e.components as Rec[]) : [];
  return {
    ...e,
    components: components.map((c) => {
      const d = typeof c.type === 'string' ? descriptorOf(c.type) : undefined;
      const given = { ...(COMPONENT_DEFAULTS[String(c.type)] ?? {}), ...((c.config as Rec | undefined) ?? {}) };
      return { key: c.key, type: c.type, config: d === undefined ? given : fillConfig(d, given), unmapped: c.unmapped ?? [] };
    }),
  };
}

/** The faction an object belongs to and its category: the fixture's objects carry neither. */
function deriveObject(e: Rec): Rec {
  const kinds = Array.isArray(e.kinds) ? (e.kinds as string[]) : [];
  const id = String(e.id);
  return {
    ...e,
    faction: e.faction ?? (/\.China/.test(id) ? 'tn.FactionChina' : 'tn.FactionUsa'),
    buildable: e.buildable ?? 'no',
    buildCompletion: e.buildCompletion ?? 'placedByPlayer',
    category: e.category ?? (kinds.includes('structure') ? 'structure' : 'unit'),
  };
}

/**
 * What a game data entry that names nothing means, in the ruleset's units: the engine's own defaults (`DEFAULT_GAME_DATA` in sim/contracts.ts, with the sim's conversions undone). The fixture
 * states only the values its tests care about; every other key was the sim's default, and a file must say it.
 */
const GAME_DATA_DEFAULTS: Rec = {
  gravity: -64, unitDamagedThreshold: 0.7, unitReallyDamagedThreshold: 0.35, partitionCellSize: 40, movementPenaltyDamageState: 'reallyDamaged', defaultStructureRubbleHeight: 8, maxTunnelCapacity: 10,
  healthBonusPercent: { regular: 100, veteran: 120, elite: 130, heroic: 150 },
  ai: {
    guardInnerModifierHuman: 1.8, guardOuterModifierHuman: 2.2, guardInnerModifierAi: 1.1, guardOuterModifierAi: 1.333, guardChaseUnitsDurationMs: 10000, guardEnemyScanRateMs: 500,
    guardEnemyReturnScanRateMs: 1000, forceIdleMs: 1000, infantryPathfindDiameter: 6, vehiclePathfindDiameter: 6,
  },
};

/**
 * A faction of the test game: its army is its side's last word (`tn.usa` is `usa`), its label the id less `Faction`, and it is offered in the setup only when a skirmish AI plays it
 * (`planned`: the ids that have a plan). The fixture's other factions stay in the ruleset, for the sim's own tests.
 */
function deriveFaction(e: Rec, planned: ReadonlySet<string>): Rec {
  const id = String(e.id);
  return {
    ...e,
    label: e.label ?? id.replace(/^[A-Za-z0-9]+\./, '').replace(/^Faction/, ''),
    baseSide: e.baseSide ?? String(e.side ?? '').replace(/^[A-Za-z0-9]+\./, ''),
    playable: planned.has(id),
  };
}

function deriveGameData(e: Rec): Rec {
  return {
    ...GAME_DATA_DEFAULTS, ...e,
    healthBonusPercent: { ...(GAME_DATA_DEFAULTS.healthBonusPercent as Rec), ...((e.healthBonusPercent as Rec | undefined) ?? {}) },
    ai: { ...(GAME_DATA_DEFAULTS.ai as Rec), ...((e.ai as Rec | undefined) ?? {}) },
  };
}

/**
 * A locomotor's unstated keys are EA's (`LocomotorTemplate` constructor, as the importer reads them: `packages/importer/src/rules/map/locomotors.ts`), not zero: the damaged
 * speed, acceleration, lift and turn rate are the healthy ones, a flier closes the whole gap to its height each tick (damping 1) with no climb limit. Neutral zeros froze a
 * badly damaged 2050 unit (damaged speed 0) and held every flier at the height it started (damping 0) (2026-10-22).
 */
function deriveLocomotor(e: Rec): Rec {
  return {
    speedDamaged: e.speed, accelerationDamaged: e.acceleration, liftDamaged: e.lift ?? 0, turnRateDamagedDegPerSec: e.turnRateDegPerSec,
    preferredHeightDamping: 1, speedLimitZ: 999999, groupMovementPriority: 'middle', airborneTargetingHeight: 2147483647, closeEnoughDist: 1, wanderLengthFactor: 1,
    ...e,
  };
}

/**
 * A weapon's unstated keys are EA's (`WeaponTemplate` constructor, as the importer reads them: `packages/importer/src/rules/map/weapons.ts`), not zero. Above all the blast: neutral
 * zeros gave every 2050 weapon `radiusDamageAffects: []`, so a shell or bomb with a radius hurt only the unit it hit (the sim skips a splash candidate whose relationship is not
 * listed), and `radiusDamageAngleDeg: 0` (2026-10-23, the 2050 visual review's weapon pass).
 */
function deriveWeapon(e: Rec): Rec {
  return {
    radiusDamageAffects: ['allies', 'enemies', 'neutrals'], radiusDamageAngleDeg: 180, targetPitch: { minDeg: -180, maxDeg: 180 }, projectileCollidesWith: ['structures'],
    shotsPerBarrel: 1, continuousFire: { oneShots: 2147483647, twoShots: 2147483647, coastMs: 0 }, minProjectileSpeed: 999999,
    ...e,
  };
}

/** `plannedFactions` are the ids of the factions that have a skirmish AI plan (the `skirmishAi` entries' ids). */
export function completeRulesFile(kind: string, entries: readonly { id: string }[], plannedFactions: ReadonlySet<string> = new Set()): { schema: string; kind: string; entries: Rec[] } {
  const shape = ENTRY_SHAPE_V6[kind as RulesKindV6];
  const done = entries.map((e) => fillShape(shape, kind === 'objects' ? fillComponents(deriveObject(e as Rec)) : kind === 'gameData' ? deriveGameData(e as Rec) : kind === 'factions' ? deriveFaction(e as Rec, plannedFactions) : kind === 'locomotors' ? deriveLocomotor(e as Rec) : kind === 'weapons' ? deriveWeapon(e as Rec) : (e as Rec)));
  return { schema: RULES_SCHEMA_V6, kind, entries: kind === 'gameData' ? done.map((g) => ({ ...g, hooks: g.hooks })) : done };
}
