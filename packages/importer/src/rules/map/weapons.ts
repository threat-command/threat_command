// Weapon mapper (plan section 6.3, "weapon" rows). Defaults are WeaponTemplate's constructor values (Weapon.cpp):
// the store has no default template. Millisecond durations are read as EA reads them (`%d` / `%u`) and kept in ms.
import type { WeaponEntryV0 } from '@threat-command/packs';
import type { BlockCursor, EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import {
  DAMAGE_TYPES, DEATH_TYPES, WEAPON_AFFECTS, WEAPON_ANTI, WEAPON_BONUS_CONDITIONS, WEAPON_BONUS_FIELDS, WEAPON_COLLIDE, WEAPON_PREFIRE,
  OBJECT_STATUS, WEAPON_RELOAD,
} from './names';
import { Reader, engineName, flagNames, report } from './reader';
import type { Where } from './reader';
import { ref } from './refs';
import { scanBool, scanInt, scanReal } from './tokens';

/**
 * `DelayBetweenShots`: one number, or `Min:a Max:b` (WeaponTemplate::parseShotDelay). The colon is a separator, so
 * "Min:100" and "Min : 100" read the same. A lone `Min:a` uses a for both ends. Values are ms, read with `%d`.
 */
function shotDelay(cur: EntryCursor, ctx: MapContext, w: Where): { min: number; max: number } {
  const f = cur.take('DelayBetweenShots');
  if (!f) return { min: 0, max: 0 };
  const toks = f.values.flatMap((v) => v.split(':')).filter((t) => t.length > 0);
  const bad = (token: string | undefined): { min: number; max: number } => {
    report(ctx, w, 'error', 'bad-value', `DelayBetweenShots = ${f.values.join(' ')}: "${token ?? ''}" is not an integer`);
    return { min: 0, max: 0 };
  };
  if (toks[0]?.toLowerCase() === 'min') {
    const min = scanInt(toks[1]);
    if (min === undefined) return bad(toks[1]);
    if (toks[2]?.toLowerCase() !== 'max') return { min, max: min };
    const max = scanInt(toks[3]);
    return max === undefined ? bad(toks[3]) : { min, max };
  }
  const only = scanInt(toks[0]);
  return only === undefined ? bad(toks[0]) : { min: only, max: only };
}

/** `Anti*` keys: each is Yes (set the bit) or No (clear it) on top of the constructor's "ground only". */
function targets(cur: EntryCursor, ctx: MapContext, w: Where): string[] {
  const on = new Set<string>(['ground']);
  for (const [key, engine] of WEAPON_ANTI.pairs) {
    const f = cur.take(key);
    if (!f) continue;
    const v = scanBool(f.values[0]);
    if (v === undefined) { new Reader(cur, ctx, w).bad(key, f.values[0], 'Yes or No'); continue; }
    if (v) on.add(engine); else on.delete(engine);
  }
  return WEAPON_ANTI.engineNames.filter((n) => on.has(n));
}

/** `WeaponBonus = CONDITION FIELD 125%`. A later line for the same condition and field replaces the earlier one. */
export function bonuses(cur: BlockCursor, ctx: MapContext, w: Where): WeaponEntryV0['bonuses'] {
  const found = new Map<number, { c: number; f: number; percent: number }>();
  for (const f of cur.takeAll('WeaponBonus')) {
    const c = f.values[0] === undefined ? -1 : WEAPON_BONUS_CONDITIONS.indexOf(f.values[0]);
    const fi = f.values[1] === undefined ? -1 : WEAPON_BONUS_FIELDS.indexOf(f.values[1]);
    const percent = scanReal(f.values[2]);
    if (c < 0 || fi < 0 || percent === undefined) {
      report(ctx, w, 'error', 'bad-value', `WeaponBonus = ${f.values.join(' ')} is not CONDITION FIELD PERCENT`);
      continue;
    }
    found.set(c * 100 + fi, { c, f: fi, percent });
  }
  return [...found.values()].sort((a, b) => a.c - b.c || a.f - b.f).map((b) => ({
    condition: WEAPON_BONUS_CONDITIONS.engineNames[b.c]!,
    field: WEAPON_BONUS_FIELDS.engineNames[b.f]!,
    percent: b.percent,
  }));
}

const INT_MAX = 2147483647;

/** `ScatterTarget = X:1.5 Y:-2`: one line per point (parseCoord2D). */
function scatterTargets(cur: BlockCursor, ctx: MapContext, w: Where): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const f of cur.takeAll('ScatterTarget')) {
    // parseCoord2D: `X:1.5 Y:-2`, with or without a space after each colon
    const m = /^X:\s*(\S+)\s+Y:\s*(\S+)$/i.exec(f.values.join(' '));
    const p = { x: m ? scanReal(m[1]) : undefined, y: m ? scanReal(m[2]) : undefined };
    if (p.x === undefined || p.y === undefined) report(ctx, w, 'error', 'bad-value', `ScatterTarget = ${f.values.join(' ')} is not X:n Y:n`);
    else out.push({ x: p.x, y: p.y });
  }
  return out;
}

/**
 * The gen.rules/1 natives of a weapon (scatter, target pitch, collisions, aim delta, continuous fire ...). Takes
 * its keys from any block cursor, so `migrate-rules` can run it over a v0 entry's `unmapped` lines.
 */
export function mapWeaponExtras(cur: BlockCursor, ctx: MapContext, w: Where): Pick<WeaponEntryV0,
  'scatter' | 'targetPitch' | 'projectileCollidesWith' | 'shotsPerBarrel' | 'autoReloadWhenIdleMs' | 'acceptableAimDeltaDeg'
  | 'damageDealtAtSelfPosition' | 'radiusDamageAngleDeg' | 'leechRange' | 'continuousFire' | 'minProjectileSpeed'
  | 'scaleProjectileSpeed' | 'shockWave' | 'requestAssistRange'> {
  const r = new Reader(cur, ctx, w);
  return {
    scatter: {
      radius: r.real('ScatterRadius', 0),
      vsInfantry: r.real('ScatterRadiusVsInfantry', 0),
      targetScalar: r.real('ScatterTargetScalar', 0),
      targets: scatterTargets(cur, ctx, w),
    },
    targetPitch: { minDeg: r.real('MinTargetPitch', -180), maxDeg: r.real('MaxTargetPitch', 180) },
    projectileCollidesWith: flagNames(WEAPON_COLLIDE, cur.takeAll('ProjectileCollidesWith'), ['STRUCTURES'], ctx, w, 'ProjectileCollidesWith'),
    shotsPerBarrel: r.int('ShotsPerBarrel', 1),
    autoReloadWhenIdleMs: r.uint('AutoReloadWhenIdle', 0),
    acceptableAimDeltaDeg: r.real('AcceptableAimDelta', 0),
    damageDealtAtSelfPosition: r.bool('DamageDealtAtSelfPosition', false),
    radiusDamageAngleDeg: r.real('RadiusDamageAngle', 180),
    leechRange: r.bool('LeechRangeWeapon', false),
    continuousFire: { oneShots: r.int('ContinuousFireOne', INT_MAX), twoShots: r.int('ContinuousFireTwo', INT_MAX), coastMs: r.uint('ContinuousFireCoast', 0) },
    minProjectileSpeed: r.real('MinWeaponSpeed', 999999),
    scaleProjectileSpeed: r.bool('ScaleWeaponSpeed', false),
    shockWave: { amount: r.real('ShockWaveAmount', 0), radius: r.real('ShockWaveRadius', 0), taperOff: r.real('ShockWaveTaperOff', 0) },
    requestAssistRange: r.real('RequestAssistRange', 0),
  };
}

/**
 * The gen.rules/4 weapon keys WP-C's runtime reads (plan 6.3): the stream object, the status a status-damage weapon applies, the historic-bonus weapon, the continue-attack
 * range, the missile's death call, waypoint following, and the two weapon OCLs. Takes its keys from any block cursor, so `migrate-rules --to 4` can run it over a
 * weapon's `unmapped` lines. The Veterancy* variants stay in `unmapped`.
 */
export function mapWeaponV4Fields(cur: BlockCursor, ctx: MapContext, w: Where): Pick<WeaponEntryV0,
  'projectileStreamName' | 'damageStatusType' | 'historicBonus' | 'continueAttackRange' | 'missileCallsOnDie' | 'capableOfFollowingWaypoints' | 'fireOcl' | 'projectileDetonationOcl'> {
  const r = new Reader(cur, ctx, w);
  const status = r.word('DamageStatusType');
  return {
    projectileStreamName: ref('object', r.word('ProjectileStreamName'), ctx, w, 'projectileStream'),
    damageStatusType: status === undefined ? null : (engineName(OBJECT_STATUS, status, ctx, w, 'DamageStatusType') ?? null),
    historicBonus: {
      timeMs: r.uint('HistoricBonusTime', 0), radius: r.real('HistoricBonusRadius', 0), count: r.uint('HistoricBonusCount', 0),
      weapon: ref('weapon', r.word('HistoricBonusWeapon'), ctx, w, 'historicBonusWeapon'),
    },
    continueAttackRange: r.real('ContinueAttackRange', 0),
    missileCallsOnDie: r.bool('MissileCallsOnDie', false),
    capableOfFollowingWaypoints: r.bool('CapableOfFollowingWaypoints', false),
    fireOcl: ref('objectCreationList', r.word('FireOCL'), ctx, w, 'fireOcl'),
    projectileDetonationOcl: ref('objectCreationList', r.word('ProjectileDetonationOCL'), ctx, w, 'projectileDetonationOcl'),
  };
}

/**
 * The gen.rules/5 weapon key (the M6b seam bug, plan 3.3): `AllowAttackGarrisonedBldgs`, which lets a unit target a garrisoned neutral building. It is written only when the INI
 * carries the line (17 stock weapons), so every other weapon entry is as it was; the sim reads it as `weapon.native.allowAttackGarrisonedBldgs` (`contain/garrison/estimate.ts`).
 * Takes its keys from any block cursor, so `migrate-rules --to 5` can run it over a weapon's `unmapped` lines.
 */
export function mapWeaponV5Fields(cur: BlockCursor, ctx: MapContext, w: Where): Pick<WeaponEntryV0, 'allowAttackGarrisonedBldgs'> {
  const r = new Reader(cur, ctx, w);
  const present = cur.takeAll('AllowAttackGarrisonedBldgs');
  if (present.length === 0) return {};
  const last = present[present.length - 1]!;
  const v = scanBool(last.values[0]);
  if (v === undefined) { r.bad('AllowAttackGarrisonedBldgs', last.values[0], 'Yes or No'); return {}; }
  return { allowAttackGarrisonedBldgs: v };
}

export function mapWeapon(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'weapon', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);

  const entry: WeaponEntryV0 = {
    id: `zh.${cur.entry.name}`,
    damage: {
      primary: r.real('PrimaryDamage', 0),
      primaryRadius: r.real('PrimaryDamageRadius', 0),
      secondary: r.real('SecondaryDamage', 0),
      secondaryRadius: r.real('SecondaryDamageRadius', 0),
      type: r.name('DamageType', DAMAGE_TYPES, 'explosion'),
      deathType: r.name('DeathType', DEATH_TYPES, 'normal'),
    },
    range: r.real('AttackRange', 0),
    minRange: r.real('MinimumAttackRange', 0),
    projectile: ref('object', r.word('ProjectileObject'), ctx, w, 'projectile'),
    projectileSpeed: r.real('WeaponSpeed', 999999),
    delayBetweenShotsMs: shotDelay(cur, ctx, w),
    clipSize: r.int('ClipSize', 0),
    clipReloadMs: r.uint('ClipReloadTime', 0),
    autoReload: r.name('AutoReloadsClip', WEAPON_RELOAD, 'yes') as WeaponEntryV0['autoReload'],
    preAttackDelayMs: r.uint('PreAttackDelay', 0),
    preAttackType: r.name('PreAttackType', WEAPON_PREFIRE, 'perShot') as WeaponEntryV0['preAttackType'],
    radiusDamageAffects: flagNames(WEAPON_AFFECTS, cur.takeAll('RadiusDamageAffects'), ['ALLIES', 'ENEMIES', 'NEUTRALS'], ctx, w, 'RadiusDamageAffects'),
    targets: targets(cur, ctx, w),
    bonuses: bonuses(cur, ctx, w),
    ...(ctx.rulesSchema === 0 ? {} : mapWeaponExtras(cur, ctx, w)),
    ...((ctx.rulesSchema ?? 0) >= 4 ? mapWeaponV4Fields(cur, ctx, w) : {}),
    ...((ctx.rulesSchema ?? 0) >= 5 ? mapWeaponV5Fields(cur, ctx, w) : {}),
    unmapped: [],
  } as WeaponEntryV0;
  const rest = cur.rest(restDomain('weapon'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
