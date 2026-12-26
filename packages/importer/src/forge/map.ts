// The Forge mapping table (Milestone 7 plan 10.2; docs/formats/forge-bridge.md "Mapping"). One row per Forge attribute and context
// to an engine kind and path, with the value conversion. This file and its neighbours in `forge/` are the only Zero Hour knowledge in
// the bridge (principle 2): Forge attribute names, INI keys and `source_context` strings go in, engine paths come out.
//
// Values are INI units, which are the ruleset's units (decision M2-D2), so numbers pass through the importer's OWN token scanners
// (`scanInt` is `%d`, `scanUnsigned` is `%u`, `scanReal` is `%f`): a Forge value reads exactly as the same text in an INI would.
// Enums go through the importer's name tables, never a copy. An attribute with no row, or one in a context its row does not accept,
// is reported with a reason, never dropped.
//
// Internal to the bridge: only `index.ts` and `types.ts` are the frozen public API.

import type { OverlayJson } from '@threat-command/packs';
import { hasConfigDescriptor, selectorText } from '@threat-command/packs';
import { moduleRow } from '../rules/moduleMap';
import { fallbackName, scanInt, scanReal, scanUnsigned } from '../rules/map/tokens';
import { DAMAGE_TYPES, LOCOMOTOR_SETS, WEAPON_SET_CONDITIONS, WEAPON_SLOTS } from '../rules/map/names';
import type { ForgeChange } from './types';

/** One engine field and the value to set. */
export interface FieldPatch { path: string; value: OverlayJson }

/** What one Forge change targets. */
export type Mapped =
  /** A field of the object itself (cost, vision, a body or behaviour component ...). */
  | { target: 'object'; patches: FieldPatch[] }
  /** A field of the weapon the object holds at (`setKey`, `slot`); the weapon is shared with other objects, so the clone rule decides. */
  | { target: 'weapon'; weapon: string; setKey: string; slot: string; patches: FieldPatch[] }
  /** A field of the locomotor the object holds in locomotor set `set` (named by Forge's context; the exporter mirrors it, see export.ts). */
  | { target: 'locomotor'; locomotor: string; set: string; patches: FieldPatch[] };

export type MapResult = { ok: true; mapped: Mapped } | { ok: false; reason: string };

// ── Forge's `source_context` ─────────────────────────────────────────────────────────────────────
export type ForgeContext =
  | { kind: 'object' }
  | { kind: 'body'; moduleClass: string; moduleTag: string }
  | { kind: 'behavior'; moduleClass: string; moduleTag: string }
  | { kind: 'locomotor'; name: string; condition: string }
  | { kind: 'weapon'; name: string; slot: string; conditionsExpr: string };

/** Forge's `parseContext` (packages/core/src/attributeContext.ts): the same tagged strings, `null` for anything else. */
export function parseForgeContext(context: string): ForgeContext | null {
  if (context === 'object') return { kind: 'object' };
  const colon = context.indexOf(':');
  if (colon < 0) return null;
  const tag = context.slice(0, colon);
  const rest = context.slice(colon + 1);
  if (tag === 'body' || tag === 'behavior') {
    const i = rest.indexOf(':');
    if (i <= 0 || i === rest.length - 1) return null;
    return { kind: tag, moduleClass: rest.slice(0, i), moduleTag: rest.slice(i + 1) };
  }
  if (tag === 'locomotor') {
    const i = rest.indexOf(':');
    if (i <= 0 || i === rest.length - 1) return null;
    return { kind: 'locomotor', name: rest.slice(0, i), condition: rest.slice(i + 1) };
  }
  if (tag === 'weapon') {
    const a = rest.indexOf(':');
    if (a <= 0) return null;
    const b = rest.indexOf(':', a + 1);
    if (b <= a + 1) return null;
    const cond = rest.slice(b + 1);
    if (!cond.startsWith('Conditions=')) return null;
    return { kind: 'weapon', name: rest.slice(0, a), slot: rest.slice(a + 1, b), conditionsExpr: cond.slice('Conditions='.length) };
  }
  return null;
}

/**
 * `Conditions=<expr>` of a weapon set to the set key of the ruleset: `None` (or nothing) is `""`; otherwise every token goes
 * through `WEAPON_SET_CONDITIONS` (the importer's fallback name for one the table lacks), sorted and joined by `+`.
 */
export function weaponSetKey(conditionsExpr: string): string {
  const names: string[] = [];
  for (const token of conditionsExpr.split(/\s+/)) {
    if (token === '' || token.toLowerCase() === 'none') continue;
    names.push(WEAPON_SET_CONDITIONS.engine(token) ?? fallbackName(token));
  }
  return names.sort().join('+');
}

// ── value readers (the importer's scanners; the whole token must be a number) ─────────────────────
const NUMBER_TEXT = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/;
const isNumberText = (text: string): boolean => NUMBER_TEXT.test(text);

type Read = (value: string) => OverlayJson | undefined;
const readInt: Read = (v) => (isNumberText(v) ? scanInt(v.trim()) : undefined);
const readUnsigned: Read = (v) => { const n = isNumberText(v) ? scanUnsigned(v.trim()) : undefined; return n; };
const readReal: Read = (v) => (isNumberText(v) ? scanReal(v.trim()) : undefined);
const readDamageType: Read = (v) => DAMAGE_TYPES.engine(v.trim());
const readExperienceTuple: Read = (v) => {
  const tokens = v.trim().split(/\s+/);
  if (tokens.length !== 4 || !tokens.every(isNumberText)) return undefined;
  const out = tokens.map((t) => scanInt(t));
  return out.every((n): n is number => n !== undefined) ? out : undefined;
};

/** `DelayBetweenShots`: one number, or `Min:a Max:b` (WeaponTemplate::parseShotDelay), read as the weapon mapper reads it. */
export function readShotDelay(value: string): { min: number; max: number } | undefined {
  const toks = value.split(/\s+/).flatMap((v) => v.split(':')).filter((t) => t.length > 0);
  if (toks[0]?.toLowerCase() === 'min') {
    const min = toks[1] !== undefined && isNumberText(toks[1]) ? scanInt(toks[1]) : undefined;
    if (min === undefined) return undefined;
    if (toks[2]?.toLowerCase() !== 'max') return { min, max: min };
    const max = toks[3] !== undefined && isNumberText(toks[3]) ? scanInt(toks[3]) : undefined;
    return max === undefined ? undefined : { min, max };
  }
  const only = toks[0] !== undefined && isNumberText(toks[0]) ? scanInt(toks[0]) : undefined;
  return only === undefined ? undefined : { min: only, max: only };
}

// ── the table ────────────────────────────────────────────────────────────────────────────────────
interface Simple { path: string; read: Read; expect: string }

/** `object` context: a direct key of the Object block. */
const OBJECT_ROWS: Record<string, Simple> = {
  buildCost: { path: 'cost.money', read: readInt, expect: 'an integer' },
  buildTime: { path: 'cost.buildTimeSec', read: readReal, expect: 'a number' },
  visionRange: { path: 'vision.range', read: readReal, expect: 'a number' },
  shroudClearingRange: { path: 'vision.shroudClearRange', read: readReal, expect: 'a number' },
  transportSlotCount: { path: 'transportSlots', read: readInt, expect: 'an integer' },
  crushableLevel: { path: 'crush.crushableLevel', read: readInt, expect: 'an integer' },
  powerOutput: { path: 'energy.production', read: readInt, expect: 'an integer' },
  experienceValue: { path: 'experience.value', read: readExperienceTuple, expect: 'four integers, one per veterancy level' },
  experienceRequired: { path: 'experience.required', read: readExperienceTuple, expect: 'four integers, one per veterancy level' },
};

/** `weapon:<W>:<SLOT>:Conditions=<expr>` context: a key of the Weapon block the object's slot resolves to. */
const WEAPON_ROWS: Record<string, Simple> = {
  primaryDamage: { path: 'damage.primary', read: readReal, expect: 'a number' },
  primaryDamageRadius: { path: 'damage.primaryRadius', read: readReal, expect: 'a number' },
  attackRange: { path: 'range', read: readReal, expect: 'a number' },
  clipSize: { path: 'clipSize', read: readInt, expect: 'an integer' },
  weaponSpeed: { path: 'projectileSpeed', read: readReal, expect: 'a number' },
  damageType: { path: 'damage.type', read: readDamageType, expect: 'a damage type' },
  scatterRadiusVsInfantry: { path: 'scatter.vsInfantry', read: readReal, expect: 'a number' },
};

/** `locomotor:<L>:<SET_cond>` context: a key of the Locomotor block. */
const LOCOMOTOR_ROWS: Record<string, Simple> = {
  speed: { path: 'speed', read: readReal, expect: 'a number' },
  speedDamaged: { path: 'speedDamaged', read: readReal, expect: 'a number' },
  turnRate: { path: 'turnRateDegPerSec', read: readReal, expect: 'a number' },
  turnRateDamaged: { path: 'turnRateDamagedDegPerSec', read: readReal, expect: 'a number' },
  acceleration: { path: 'acceleration', read: readReal, expect: 'a number' },
  accelerationDamaged: { path: 'accelerationDamaged', read: readReal, expect: 'a number' },
  braking: { path: 'braking', read: readReal, expect: 'a number' },
  minTurnSpeed: { path: 'minTurnSpeed', read: readReal, expect: 'a number' },
};

/**
 * Attributes the game derives from another when the INI omits them (ThingTemplate: `ShroudClearingRange` defaults to `VisionRange`;
 * LocomotorTemplate::validate(): a negative `*Damaged` takes the undamaged value). Keys are the base attribute.
 */
export const DEPENDENTS: Readonly<Record<string, string>> = {
  visionRange: 'shroudClearingRange', speed: 'speedDamaged', turnRate: 'turnRateDamaged', acceleration: 'accelerationDamaged',
};

/** Forge attributes that have a row somewhere, in the order the exporter emits them (stable across runs). */
export const MAPPED_ATTRIBUTES: readonly string[] = [
  ...Object.keys(OBJECT_ROWS),
  'maxSimultaneousOfType', 'maxHealth', 'initialHealth', 'stealthDelay', 'detectionRange',
  ...Object.keys(WEAPON_ROWS).slice(0, 3), 'delayBetweenShots', 'clipReloadTime', ...Object.keys(WEAPON_ROWS).slice(3),
  ...Object.keys(LOCOMOTOR_ROWS),
];

/** Position of an attribute in the table (rows of one entry are emitted in this order). */
export function attributeOrder(attribute: string): number {
  const i = MAPPED_ATTRIBUTES.indexOf(attribute);
  return i < 0 ? MAPPED_ATTRIBUTES.length : i;
}

const bad = (change: ForgeChange, expect: string): MapResult => ({ ok: false, reason: `${change.attribute} = "${change.value}" is not ${expect}` });
const wrongContext = (change: ForgeChange, accepted: string): MapResult => ({
  ok: false, reason: `${change.attribute} has no engine field in the context "${change.context}" (the mapping reads it from ${accepted})`,
});

const BY_SUPERWEAPON_RULE = 'determinedbysuperweaponrestriction';

/** The module-class names whose config carries the field (a Forge `behavior:<class>:<tag>` context). */
const STEALTH_CLASS = 'StealthUpdate';
const DETECTOR_CLASS = 'StealthDetectorUpdate';

/** Maps one Forge change. Pure; the exporter decides sharing and cloning from the target. */
export function mapChange(change: ForgeChange): MapResult {
  const ctx = parseForgeContext(change.context);
  if (change.context === '') return { ok: false, reason: `Forge has no ${change.attribute} attribute row for this unit, so there is no source context to place it` };
  if (ctx === null) return { ok: false, reason: `unreadable source context "${change.context}"` };
  const { attribute } = change;

  // object-level rows
  if (attribute in OBJECT_ROWS) {
    if (ctx.kind !== 'object') return wrongContext(change, 'the Object block');
    const row = OBJECT_ROWS[attribute]!;
    const value = row.read(change.value);
    if (value === undefined) return bad(change, row.expect);
    return { ok: true, mapped: { target: 'object', patches: [{ path: row.path, value }] } };
  }

  if (attribute === 'maxSimultaneousOfType') {
    if (ctx.kind !== 'object') return wrongContext(change, 'the Object block');
    const text = change.value.trim();
    if (text.toLowerCase() === BY_SUPERWEAPON_RULE) {
      return { ok: true, mapped: { target: 'object', patches: [{ path: 'maxSimultaneousOfType', value: 0 }, { path: 'maxSimultaneousBySuperweaponRule', value: true }] } };
    }
    const n = readInt(text);
    if (typeof n !== 'number' || n < 0 || n > 65535) return bad(change, '0..65535 or DeterminedBySuperweaponRestriction');
    return { ok: true, mapped: { target: 'object', patches: [{ path: 'maxSimultaneousOfType', value: n }, { path: 'maxSimultaneousBySuperweaponRule', value: false }] } };
  }

  // body and behaviour components, addressed by their module tag
  if (attribute === 'maxHealth' || attribute === 'initialHealth') {
    if (ctx.kind !== 'body') return wrongContext(change, 'a Body module');
    // A body whose engine component has no config descriptor (the hive and undead bodies) cannot be patched: the applier refuses the whole stack.
    const bodyType = moduleRow(ctx.moduleClass)?.type;
    if (bodyType === undefined || !hasConfigDescriptor(bodyType)) return { ok: false, reason: `${ctx.moduleClass} (${bodyType ?? 'not ported'}) has no editable config in the engine yet` };
    const value = readReal(change.value);
    if (value === undefined) return bad(change, 'a number');
    return { ok: true, mapped: { target: 'object', patches: [{ path: `components${selectorText([['key', ctx.moduleTag]])}.config.${attribute}`, value }] } };
  }
  if (attribute === 'stealthDelay') {
    if (ctx.kind !== 'behavior' || ctx.moduleClass !== STEALTH_CLASS) return wrongContext(change, `a ${STEALTH_CLASS} behaviour`);
    const value = readUnsigned(change.value);
    if (value === undefined) return bad(change, 'an unsigned integer');
    return { ok: true, mapped: { target: 'object', patches: [{ path: `components${selectorText([['key', ctx.moduleTag]])}.config.stealthDelayMs`, value }] } };
  }
  if (attribute === 'detectionRange') {
    if (ctx.kind !== 'behavior' || ctx.moduleClass !== DETECTOR_CLASS) return wrongContext(change, `a ${DETECTOR_CLASS} behaviour`);
    const value = readReal(change.value);
    if (value === undefined) return bad(change, 'a number');
    return { ok: true, mapped: { target: 'object', patches: [{ path: `components${selectorText([['key', ctx.moduleTag]])}.config.detectionRange`, value }] } };
  }

  // weapon rows
  if (attribute in WEAPON_ROWS || attribute === 'delayBetweenShots' || attribute === 'clipReloadTime') {
    if (ctx.kind !== 'weapon') return wrongContext(change, 'a Weapon block');
    const slot = WEAPON_SLOTS.engine(ctx.slot);
    if (slot === undefined) return { ok: false, reason: `"${ctx.slot}" is not a weapon slot` };
    const base = { target: 'weapon' as const, weapon: ctx.name, setKey: weaponSetKey(ctx.conditionsExpr), slot };
    if (attribute === 'delayBetweenShots') {
      const d = readShotDelay(change.value);
      if (d === undefined) return bad(change, 'an integer (or Min:a Max:b)');
      return { ok: true, mapped: { ...base, patches: [{ path: 'delayBetweenShotsMs.min', value: d.min }, { path: 'delayBetweenShotsMs.max', value: d.max }] } };
    }
    if (attribute === 'clipReloadTime') {
      const value = readUnsigned(change.value);
      if (value === undefined) return bad(change, 'an unsigned integer');
      const path = change.iniKey === 'AutoReloadWhenIdle' ? 'autoReloadWhenIdleMs' : 'clipReloadMs';
      return { ok: true, mapped: { ...base, patches: [{ path, value }] } };
    }
    if (attribute === 'weaponSpeed' && change.iniKey === 'LaserSpeed') {
      return { ok: false, reason: 'weaponSpeed came from LaserSpeed, which has no engine field' };
    }
    const row = WEAPON_ROWS[attribute]!;
    const value = row.read(change.value);
    if (value === undefined) return bad(change, row.expect);
    return { ok: true, mapped: { ...base, patches: [{ path: row.path, value }] } };
  }

  // locomotor rows
  if (attribute in LOCOMOTOR_ROWS) {
    if (ctx.kind !== 'locomotor') return wrongContext(change, 'a Locomotor block');
    const set = LOCOMOTOR_SETS.engine(ctx.condition);
    if (set === undefined) return { ok: false, reason: `"${ctx.condition}" is not a locomotor set` };
    const row = LOCOMOTOR_ROWS[attribute]!;
    const value = row.read(change.value);
    if (value === undefined) return bad(change, row.expect);
    return { ok: true, mapped: { target: 'locomotor', locomotor: ctx.name, set, patches: [{ path: row.path, value }] } };
  }

  return { ok: false, reason: `no engine field is mapped for ${attribute} yet` };
}
