// The tuning panel's catalogue (Milestone 7 WP-B, plan 9.2): which fields of a unit the in-game balance panel offers, how they are grouped
// and labelled, and how one catalogue row becomes concrete fields of one template (`fieldSlotsOf`). Engine names only (principle 2): the paths
// are `gen.rules/3` paths (`docs/formats/ruleset.md`), never INI keys. Every row's `(kind, pathPattern)` is `live` or `newObjects` in the sim's
// registry (`classifyLiveField`, @threat-command/sim); `tests/tuning/catalog.test.ts` checks it, so the panel never offers a restart-only field.
//
// Pure, no DOM: the worker's tuning host (`apps/game/src/sim/tuningHost.ts`) resolves the slots over its ruleset docs and the panel reads
// the catalogue for labels, units and groups.

import { formatPath, parsePath, selectorText } from '@threat-command/packs';
import type { OverlayJson, PathPair, PathStep, RulesDocs } from '@threat-command/packs';

export type TuningGroupId = 'cost' | 'body' | 'weapon' | 'armor' | 'movement' | 'vision' | 'refs';
export type TuningKind = 'objects' | 'weapons' | 'armors' | 'locomotors';
export type SharedKind = 'weapons' | 'armors' | 'locomotors';

/** Display order of the groups. `refs` (the template's reference fields) is never drawn as rows: the panel's model reads it to clone. */
export const TUNING_GROUPS: readonly { id: TuningGroupId; label: string }[] = [
  { id: 'cost', label: 'Cost and build' },
  { id: 'body', label: 'Body' },
  { id: 'weapon', label: 'Weapons' },
  { id: 'armor', label: 'Armour' },
  { id: 'movement', label: 'Movement' },
  { id: 'vision', label: 'Vision' },
];

export interface TunableField {
  /** Unique row id; `TuningFieldView.row` carries it. */
  id: string;
  group: TuningGroupId;
  label: string;
  /** The kind the value lives in: `objects` for the template's own fields, the shared kind for a weapon, armour or locomotor field. */
  kind: TuningKind;
  /** `patternOf` form of the path inside that entry (`components[].config.maxHealth`, `damagePercent.*`). */
  pathPattern: string;
  /** Display unit (`$`, `s`, `ms`, `%`, `/s`, `°/s`); '' for a plain number. */
  unit: string;
  /** What the sim's registry says (the catalogue test pins it): `live` or only new units. */
  liveHint: 'live' | 'newObjects';
  /** The ruleset type is `int` (`FIELDS`): a `set` must be a whole number; `add` and `mul` round half away from zero. */
  integer: boolean;
  /** Shown even when the value is 0; other rows at 0 fold under "more fields" (a weapon with no clip has clip size 0). */
  core: boolean;
}

const row = (id: string, group: TuningGroupId, label: string, kind: TuningKind, pathPattern: string, unit: string, o: { integer?: boolean; core?: boolean; liveHint?: 'live' | 'newObjects' } = {}): TunableField =>
  ({ id, group, label, kind, pathPattern, unit, liveHint: o.liveHint ?? 'live', integer: o.integer ?? false, core: o.core ?? true });

/** The catalogue. Order within a group is display order. */
export const TUNABLE_FIELDS: readonly TunableField[] = [
  row('cost.money', 'cost', 'Cost', 'objects', 'cost.money', '$', { integer: true }),
  row('cost.buildTimeSec', 'cost', 'Build time', 'objects', 'cost.buildTimeSec', 's'),

  row('body.maxHealth', 'body', 'Max health', 'objects', 'components[].config.maxHealth', '', { liveHint: 'newObjects' }),
  row('body.initialHealth', 'body', 'Initial health', 'objects', 'components[].config.initialHealth', '', { liveHint: 'newObjects' }),

  row('weapon.damage.primary', 'weapon', 'Damage', 'weapons', 'damage.primary', ''),
  row('weapon.damage.primaryRadius', 'weapon', 'Damage radius', 'weapons', 'damage.primaryRadius', ''),
  row('weapon.damage.secondary', 'weapon', 'Secondary damage', 'weapons', 'damage.secondary', '', { core: false }),
  row('weapon.damage.secondaryRadius', 'weapon', 'Secondary radius', 'weapons', 'damage.secondaryRadius', '', { core: false }),
  row('weapon.range', 'weapon', 'Range', 'weapons', 'range', ''),
  row('weapon.minRange', 'weapon', 'Minimum range', 'weapons', 'minRange', '', { core: false }),
  row('weapon.delayBetweenShotsMs.min', 'weapon', 'Shot delay, min', 'weapons', 'delayBetweenShotsMs.min', 'ms', { integer: true }),
  row('weapon.delayBetweenShotsMs.max', 'weapon', 'Shot delay, max', 'weapons', 'delayBetweenShotsMs.max', 'ms', { integer: true }),
  row('weapon.clipSize', 'weapon', 'Clip size', 'weapons', 'clipSize', '', { integer: true }),
  row('weapon.clipReloadMs', 'weapon', 'Clip reload', 'weapons', 'clipReloadMs', 'ms', { integer: true }),
  row('weapon.autoReloadWhenIdleMs', 'weapon', 'Idle reload', 'weapons', 'autoReloadWhenIdleMs', 'ms', { integer: true, core: false }),
  row('weapon.preAttackDelayMs', 'weapon', 'Pre-attack delay', 'weapons', 'preAttackDelayMs', 'ms', { integer: true, core: false }),
  row('weapon.projectileSpeed', 'weapon', 'Projectile speed', 'weapons', 'projectileSpeed', '/s', { core: false }),
  row('weapon.scatter.radius', 'weapon', 'Scatter radius', 'weapons', 'scatter.radius', '', { core: false }),
  row('weapon.scatter.vsInfantry', 'weapon', 'Scatter vs infantry', 'weapons', 'scatter.vsInfantry', '', { core: false }),

  // one catalogue row; `fieldSlotsOf` expands it over the damage types the armour lists
  row('armor.damagePercent', 'armor', 'Damage taken', 'armors', 'damagePercent.*', '%'),

  row('movement.speed', 'movement', 'Speed', 'locomotors', 'speed', '/s'),
  row('movement.speedDamaged', 'movement', 'Speed when damaged', 'locomotors', 'speedDamaged', '/s'),
  row('movement.acceleration', 'movement', 'Acceleration', 'locomotors', 'acceleration', '/s²'),
  row('movement.accelerationDamaged', 'movement', 'Acceleration when damaged', 'locomotors', 'accelerationDamaged', '/s²', { core: false }),
  row('movement.braking', 'movement', 'Braking', 'locomotors', 'braking', '/s²'),
  row('movement.turnRateDegPerSec', 'movement', 'Turn rate', 'locomotors', 'turnRateDegPerSec', '°/s'),
  row('movement.turnRateDamagedDegPerSec', 'movement', 'Turn rate when damaged', 'locomotors', 'turnRateDamagedDegPerSec', '°/s', { core: false }),
  row('movement.minSpeed', 'movement', 'Minimum speed', 'locomotors', 'minSpeed', '/s', { core: false }),
  row('movement.lift', 'movement', 'Lift', 'locomotors', 'lift', '', { core: false }),
  row('movement.liftDamaged', 'movement', 'Lift when damaged', 'locomotors', 'liftDamaged', '', { core: false }),

  row('vision.range', 'vision', 'Vision range', 'objects', 'vision.range', ''),
  row('vision.shroudClearRange', 'vision', 'Shroud clear range', 'objects', 'vision.shroudClearRange', ''),

  // the template's own reference fields: drawn as the "via" line, read by the model for "only this unit" (clone, ref set, patch)
  row('ref.weapon', 'refs', 'Weapon', 'objects', 'weaponSets[].weapons[].ref', ''),
  row('ref.armor', 'refs', 'Armour', 'objects', 'armorSets[].armor', ''),
  row('ref.locomotor', 'refs', 'Locomotor', 'objects', 'locomotorSets[].refs', ''),
];

export const catalogRow = (id: string): TunableField | undefined => TUNABLE_FIELDS.find((r) => r.id === id);

/** Damage types shown without unfolding the armour group: the ones stock weapons deal most. The rest fold under "more damage types". */
export const COMMON_DAMAGE_TYPES: readonly string[] = [
  'armorPiercing', 'explosion', 'smallArms', 'gattling', 'infantryMissile', 'jetMissiles', 'flame', 'comancheVulcan', 'sniper', 'poison', 'radiation',
  'laser', 'particleBeam', 'microwave', 'crush',
];

/** `armorPiercing` -> `Armor piercing` (engine names, made readable; never INI names). */
export function humanize(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** `pk.AmericaTankCrusader` -> `AmericaTankCrusader`: an id without its namespace (the clone-id rule of docs/formats/overlay.md). */
export const shortId = (id: string): string => id.replace(/^[a-z]+\./, '');

// ---------------------------------------------------------------------------------------------------------
// Resolution: catalogue rows -> the concrete fields of one template

/** A template's reference to a shared definition: the ref field's canonical path and its current value (a list for locomotor sets). */
export interface RefSite {
  /** `weaponSets[key=].weapons[slot=primary].ref`, `armorSets[key=].armor`, `locomotorSets[set=normal].refs` */
  path: string;
  value: string | readonly string[];
  /** The set key (`""` for the default set) and, for weapons, the slot. */
  key: string;
  slot: string | null;
}

/** One shared definition a template uses: the id, every site that names it, and the title the panel's group header shows. */
export interface DefUse {
  kind: SharedKind;
  id: string;
  sites: RefSite[];
  title: string;
}

/** One concrete field of a template: a catalogue row bound to an entry and a canonical path. */
export interface FieldSlot {
  row: TunableField;
  /** The row label, or for armour the damage type. */
  label: string;
  kind: TuningKind;
  entry: string;
  path: string;
  /** The shared definition this field lives in; null for the template's own fields. */
  def: DefUse | null;
  /** For `components[].config.*`: the component's type (the registry covers `body.*` only). */
  componentType: string | null;
}

type Entry = Record<string, unknown>;
const isRecord = (v: unknown): v is Entry => typeof v === 'object' && v !== null && !Array.isArray(v);
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The entries of a kind by id (a lookup over the docs; the docs are never changed). */
export function entryIndex(docs: RulesDocs, kind: string): Map<string, Entry> {
  const m = new Map<string, Entry>();
  for (const e of docs[kind]?.entries ?? []) if (isRecord(e) && typeof e.id === 'string') m.set(e.id, e);
  return m;
}

const SLOT_ORDER = ['primary', 'secondary', 'tertiary'];
const slotLabel = (slot: string): string => `${humanize(slot)} weapon`;
/** `Movement` for the normal locomotor set, `Movement (panic set)` for another. */
export const movementTitle = (set: string): string => (set === 'normal' || set === '' ? 'Movement' : `Movement (${set} set)`);
const setLabel = (key: string): string => (key === '' ? 'default set' : `${key} set`);

/**
 * The shared definitions a template uses, by kind: every distinct weapon in its weapon sets (with every set and slot naming it), every
 * armour of its armour sets, and every locomotor of every locomotor set, per set (`normal` first): solar.io's rule (decisions 2026-10-19) is that a
 * movement edit changes every locomotor the unit holds at that set, so the panel groups movement by set.
 */
export function defUsesOf(template: Entry): DefUse[] {
  const out: DefUse[] = [];
  const weapons = new Map<string, RefSite[]>();
  for (const ws of asArray(template.weaponSets)) {
    if (!isRecord(ws)) continue;
    const key = str(ws.key);
    for (const w of asArray(ws.weapons)) {
      if (!isRecord(w) || typeof w.ref !== 'string') continue;
      const slot = str(w.slot);
      const path = `weaponSets${selectorText([['key', key]])}.weapons${selectorText([['slot', slot]])}.ref`;
      const list = weapons.get(w.ref) ?? [];
      list.push({ path, value: w.ref, key, slot });
      weapons.set(w.ref, list);
    }
  }
  const weaponDefs = [...weapons].map(([id, sites]): DefUse => {
    const slots = [...new Set(sites.map((s) => s.slot ?? ''))].sort((a, b) => SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b));
    const keys = [...new Set(sites.map((s) => s.key))];
    const onlyDefault = keys.length === 1 && keys[0] === '';
    const title = `${slots.map(slotLabel).join(' and ')}${onlyDefault ? '' : ` (${keys.map(setLabel).join(', ')})`}`;
    return { kind: 'weapons', id, sites, title };
  });
  // default-set weapons first, then by slot
  const rank = (d: DefUse): number => (d.sites.some((s) => s.key === '') ? 0 : 10) + Math.min(...d.sites.map((s) => { const i = SLOT_ORDER.indexOf(s.slot ?? ''); return i < 0 ? 9 : i; }));
  out.push(...weaponDefs.sort((a, b) => rank(a) - rank(b)));

  const armors = new Map<string, RefSite[]>();
  for (const as of asArray(template.armorSets)) {
    if (!isRecord(as) || typeof as.armor !== 'string') continue;
    const key = str(as.key);
    const list = armors.get(as.armor) ?? [];
    list.push({ path: `armorSets${selectorText([['key', key]])}.armor`, value: as.armor, key, slot: null });
    armors.set(as.armor, list);
  }
  for (const [id, sites] of armors) {
    const keys = sites.map((s) => s.key);
    out.push({ kind: 'armors', id, sites, title: keys.length === 1 && keys[0] === '' ? 'Armour' : `Armour (${keys.map(setLabel).join(', ')})` });
  }

  const locoSets = asArray(template.locomotorSets).filter(isRecord);
  const ordered = [...locoSets.filter((ls) => str(ls.set) === 'normal'), ...locoSets.filter((ls) => str(ls.set) !== 'normal')];
  for (const ls of ordered) {
    const set = str(ls.set);
    const refs = asArray(ls.refs).filter((r): r is string => typeof r === 'string');
    for (const id of new Set(refs)) {
      out.push({ kind: 'locomotors', id, sites: [{ path: `locomotorSets${selectorText([['set', set]])}.refs`, value: refs, key: set, slot: null }], title: movementTitle(set) });
    }
  }
  return out;
}

/** Reads a canonical path inside an entry (key selectors match exactly one item); undefined when any step is missing. Never mutates. */
export function readPath(entry: unknown, path: string | readonly PathStep[]): OverlayJson | undefined {
  const steps = typeof path === 'string' ? parsePath(path) : path;
  if (!Array.isArray(steps)) return undefined;
  let cur: unknown = entry;
  for (const step of steps) {
    if (!isRecord(cur) || !(step.name in cur)) return undefined;
    cur = cur[step.name];
    for (const sel of step.selectors) {
      if (!Array.isArray(cur)) return undefined;
      const items: unknown[] = cur;
      const hits = items.filter((item) => isRecord(item) && sel.every((p: PathPair) => String(item[p.key]) === p.value));
      if (hits.length !== 1) return undefined;
      cur = hits[0];
    }
  }
  return cur as OverlayJson;
}

/** The body components of a template (`body.*` types), in module order. */
function bodiesOf(template: Entry): { key: string; type: string; config: Entry }[] {
  return asArray(template.components)
    .filter((c): c is Entry => isRecord(c) && str(c.type).startsWith('body.') && isRecord(c.config))
    .map((c) => ({ key: str(c.key), type: str(c.type), config: c.config as Entry }));
}

const fieldPath = (pattern: string): string => {
  const steps = parsePath(pattern);
  if (!Array.isArray(steps)) throw new Error(`catalog: bad pattern ${pattern}`);
  return formatPath(steps);
};

/**
 * Every concrete field of one template, in display order: cost, body, one block per weapon (with its sites), armour, movement, vision, and the
 * reference fields. `docs` is the ruleset the panel shows (the base, or the result of a stack: a weapon field then lives in the clone the
 * template's set names after the stack). Fields whose value is missing from the entry are left out, never shown as dashes.
 */
export function fieldSlotsOf(templateId: string, docs: RulesDocs): FieldSlot[] {
  const objects = entryIndex(docs, 'objects');
  const t = objects.get(templateId);
  if (!t) return [];
  const out: FieldSlot[] = [];
  const own = (r: TunableField, path: string, label = r.label, componentType: string | null = null): void => {
    if (typeof readPath(t, path) === 'number') out.push({ row: r, label, kind: 'objects', entry: templateId, path, def: null, componentType });
  };
  for (const r of TUNABLE_FIELDS) if (r.group === 'cost') own(r, fieldPath(r.pathPattern));
  const bodies = bodiesOf(t);
  for (const b of bodies) {
    for (const r of TUNABLE_FIELDS.filter((x) => x.group === 'body')) {
      const field = r.pathPattern.slice('components[].config.'.length);
      own(r, `components${selectorText([['key', b.key]])}.config.${field}`, bodies.length > 1 ? `${r.label} (${b.key})` : r.label, b.type);
    }
  }
  const defs = defUsesOf(t);
  const indexes: Record<SharedKind, Map<string, Entry>> = { weapons: entryIndex(docs, 'weapons'), armors: entryIndex(docs, 'armors'), locomotors: entryIndex(docs, 'locomotors') };
  const groupOf: Record<SharedKind, TuningGroupId> = { weapons: 'weapon', armors: 'armor', locomotors: 'movement' };
  for (const kind of ['weapons', 'armors', 'locomotors'] as const) {
    for (const def of defs.filter((d) => d.kind === kind)) {
      const e = indexes[kind].get(def.id);
      if (!e) continue;
      for (const r of TUNABLE_FIELDS.filter((x) => x.group === groupOf[kind])) {
        if (r.pathPattern === 'damagePercent.*') {
          const dp = isRecord(e.damagePercent) ? e.damagePercent : {};
          const types = Object.keys(dp).filter((k) => typeof dp[k] === 'number');
          const common = types.filter((k) => COMMON_DAMAGE_TYPES.includes(k)).sort((a, b) => COMMON_DAMAGE_TYPES.indexOf(a) - COMMON_DAMAGE_TYPES.indexOf(b));
          const rest = types.filter((k) => !COMMON_DAMAGE_TYPES.includes(k)).sort();
          for (const k of [...common, ...rest]) {
            out.push({ row: { ...r, core: COMMON_DAMAGE_TYPES.includes(k) }, label: humanize(k), kind, entry: def.id, path: `damagePercent.${k}`, def, componentType: null });
          }
          continue;
        }
        const path = fieldPath(r.pathPattern);
        if (typeof readPath(e, path) === 'number') out.push({ row: r, label: r.label, kind, entry: def.id, path, def, componentType: null });
      }
    }
  }
  for (const r of TUNABLE_FIELDS) if (r.group === 'vision') own(r, fieldPath(r.pathPattern));
  for (const def of defs) {
    const r = TUNABLE_FIELDS.find((x) => x.id === (def.kind === 'weapons' ? 'ref.weapon' : def.kind === 'armors' ? 'ref.armor' : 'ref.locomotor')) as TunableField;
    for (const site of def.sites) if (!out.some((s) => s.row.group === 'refs' && s.path === site.path)) out.push({ row: r, label: def.title, kind: 'objects', entry: templateId, path: site.path, def, componentType: null });
  }
  return out;
}

/**
 * The group title of a shared definition from a field's via line (the panel only gets `TuningFieldView`s): `Primary weapon`,
 * `Secondary weapon (playerUpgrade set)`, `Armour`, `Movement`. The same words `defUsesOf` writes.
 */
export function titleFromVia(kind: string, via: string | null): string {
  if (via === null) return kind === 'armors' ? 'Armour' : kind === 'locomotors' ? 'Movement' : 'Weapon';
  const arrow = via.lastIndexOf(' -> ');
  const sites = (arrow < 0 ? via : via.slice(0, arrow)).split(', ');
  const keys: string[] = [];
  const slots: string[] = [];
  for (const s of sites) {
    const steps = parsePath(s);
    if (!Array.isArray(steps)) continue;
    for (const st of steps) for (const sel of st.selectors) for (const p of sel) {
      if ((p.key === 'key' || p.key === 'set') && !keys.includes(p.value)) keys.push(p.value);
      if (p.key === 'slot' && !slots.includes(p.value)) slots.push(p.value);
    }
  }
  if (kind === 'locomotors') return movementTitle(keys[0] ?? 'normal');
  const onlyDefault = keys.length === 1 && keys[0] === '';
  const sets = onlyDefault || keys.length === 0 ? '' : ` (${keys.map(setLabel).join(', ')})`;
  if (kind === 'armors') return `Armour${sets}`;
  slots.sort((a, b) => SLOT_ORDER.indexOf(a) - SLOT_ORDER.indexOf(b));
  return `${slots.length > 0 ? slots.map(slotLabel).join(' and ') : 'Weapon'}${sets}`;
}

/** The via line of a field reached through a reference (plan 8): `weaponSets[key=].weapons[slot=primary] -> ov.X`; null for the template's own fields. */
export function viaOf(slot: FieldSlot): string | null {
  if (slot.def === null || slot.row.group === 'refs') return null;
  const sites = slot.def.sites.map((s) => s.path.replace(/\.(ref|armor|refs)$/, ''));
  return `${sites.join(', ')} -> ${slot.def.id}`;
}

// ---------------------------------------------------------------------------------------------------------
// Users of shared definitions (the local fallback for WP-C's `referenceIndexFromRuleset`)

export type UsersIndex = Record<SharedKind, Map<string, string[]>>;

/**
 * Which objects name each weapon, armour and locomotor in their weapon, armour and locomotor sets (the set slots: what "All N users" means).
 * The local stand-in for `referenceIndexFromRuleset` (@threat-command/importer/forge, WP-C) until it lands; it counts set slots only, as the index's
 * `weaponSet` / `armorSet` / `locomotorSet` uses do. Ids are sorted.
 */
export function localUsersIndex(docs: RulesDocs): UsersIndex {
  const sets: Record<SharedKind, Map<string, Set<string>>> = { weapons: new Map(), armors: new Map(), locomotors: new Map() };
  const add = (kind: SharedKind, def: string, user: string): void => {
    const s = sets[kind].get(def) ?? new Set<string>();
    s.add(user);
    sets[kind].set(def, s);
  };
  for (const e of docs.objects?.entries ?? []) {
    if (!isRecord(e) || typeof e.id !== 'string') continue;
    for (const ws of asArray(e.weaponSets)) for (const w of asArray(isRecord(ws) ? ws.weapons : [])) if (isRecord(w) && typeof w.ref === 'string') add('weapons', w.ref, e.id);
    for (const as of asArray(e.armorSets)) if (isRecord(as) && typeof as.armor === 'string') add('armors', as.armor, e.id);
    for (const ls of asArray(e.locomotorSets)) for (const r of asArray(isRecord(ls) ? ls.refs : [])) if (typeof r === 'string') add('locomotors', r, e.id);
  }
  const out: UsersIndex = { weapons: new Map(), armors: new Map(), locomotors: new Map() };
  for (const kind of ['weapons', 'armors', 'locomotors'] as const) for (const [k, v] of sets[kind]) out[kind].set(k, [...v].sort());
  return out;
}
