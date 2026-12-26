// Object mapper (plan section 6.3, "object" rows). One resolved Object or ObjectReskin entry to an ObjectEntryV0.
// Every native field is always present; an absent INI field gives the value the game holds after load (the
// ThingTemplate constructor, since the resolver already applied DefaultThingTemplate's own lines).
import type {
  ArmorSetV0, LocomotorSetNameV0, LocomotorSetV0, ObjectEntryV0, ObjectEntryV2, PrerequisiteV0, UnmappedEntryV0, WeaponSetV0, WeaponSlotNameV0,
} from '@threat-command/packs';
import type { BlockCursor, EntryCursor, Mapped, MapContext } from '../contracts';
import { mapModules } from './components';
import { restDomain } from './domains';
import {
  ARMOR_SET_CONDITIONS, BUILDABLE, EDITOR_SORTING, GEOMETRY, KIND_OF, LOCOMOTOR_SETS, WEAPON_SET_CONDITIONS, WEAPON_SLOTS,
} from './names';
import { Reader, flagNames, labelText, report } from './reader';
import type { Where } from './reader';
import { mapObjectNatives } from './objectNatives';
import { ref, refList } from './refs';
import { fieldLine } from './tokens';

/** A block type's leftover lines, wrapped so the set they came from stays recognizable. */
function wrap(header: readonly string[], entries: UnmappedEntryV0[]): UnmappedEntryV0[] {
  return entries.length === 0 ? [] : [{ block: header.join(' '), entries }];
}

function armorSets(cur: BlockCursor, ctx: MapContext, w: Where, rules: UnmappedEntryV0[], skin: UnmappedEntryV0[]): ArmorSetV0[] {
  const sets: ArmorSetV0[] = [];
  for (const b of cur.blocks('ArmorSet')) {
    const condFields = b.takeAll('Conditions');
    const conditions = flagNames(ARMOR_SET_CONDITIONS, condFields, [], ctx, w, 'ArmorSet Conditions').sort();
    const armor = ref('armor', b.take('Armor')?.values[0], ctx, w, 'armorSets.armor');
    const rest = b.rest((k) => (k.toLowerCase() === 'damagefx' ? 'skin' : 'rules'));
    rules.push(...wrap(b.header, rest.rules));
    // The skin keeps the conditions line so the DamageFX can be matched back to its set.
    const cond = condFields.map((f) => fieldLine(f.key, f.values));
    skin.push(...wrap(b.header, rest.skin.length === 0 ? [] : [...cond, ...rest.skin]));
    sets.push({ key: conditions.join('+'), conditions, armor });
  }
  return sets;
}

function weaponSets(cur: BlockCursor, ctx: MapContext, w: Where): WeaponSetV0[] {
  const sets: WeaponSetV0[] = [];
  for (const b of cur.blocks('WeaponSet')) {
    const conditions = flagNames(WEAPON_SET_CONDITIONS, b.takeAll('Conditions'), [], ctx, w, 'WeaponSet Conditions').sort();
    const bySlot = new Map<number, string>();
    for (const f of b.takeAll('Weapon')) {
      const slot = f.values[0] === undefined ? -1 : WEAPON_SLOTS.indexOf(f.values[0]);
      if (slot < 0) {
        report(ctx, w, 'error', 'bad-value', `Weapon = ${f.values.join(' ')}: "${f.values[0] ?? ''}" is not a weapon slot`);
        continue;
      }
      const weapon = ref('weapon', f.values[1], ctx, w, 'weaponSets.weapons.ref');
      if (weapon === null) bySlot.delete(slot);
      else bySlot.set(slot, weapon);
    }
    const weapons = [...bySlot.entries()].sort((a, c) => a[0] - c[0])
      .map(([slot, weapon]) => ({ slot: WEAPON_SLOTS.engineNames[slot] as WeaponSlotNameV0, ref: weapon }));
    const r = new Reader(b, ctx, w);
    const shareReloadTime = r.bool('ShareWeaponReloadTime', false);
    const lockSharedAcrossSets = r.bool('WeaponLockSharedAcrossSets', false);
    const rest = b.rest(() => 'rules');
    sets.push({ key: conditions.join('+'), conditions, weapons, shareReloadTime, lockSharedAcrossSets, unmapped: rest.rules });
  }
  return sets;
}

function locomotorSets(cur: BlockCursor, ctx: MapContext, w: Where): LocomotorSetV0[] {
  const bySet = new Map<number, string[]>();
  for (const f of cur.takeAll('Locomotor')) {
    const idx = f.values[0] === undefined ? -1 : LOCOMOTOR_SETS.indexOf(f.values[0]);
    if (idx < 0) {
      report(ctx, w, 'error', 'bad-value', `Locomotor = ${f.values.join(' ')}: "${f.values[0] ?? ''}" is not a locomotor set`);
      continue;
    }
    bySet.set(idx, refList('locomotor', f.values.slice(1), ctx, w, 'locomotorSets.refs'));
  }
  return [...bySet.entries()].sort((a, c) => a[0] - c[0])
    .map(([idx, refs]) => ({ set: LOCOMOTOR_SETS.engineNames[idx] as LocomotorSetNameV0, refs }));
}

function prerequisites(cur: BlockCursor, ctx: MapContext, w: Where, rules: UnmappedEntryV0[]): PrerequisiteV0[] {
  const out: PrerequisiteV0[] = [];
  for (const b of cur.blocks('Prerequisites')) {
    const items: { line: number; p: PrerequisiteV0 }[] = [];
    for (const f of b.takeAll('Object')) {
      const anyOfObjects = refList('object', f.values, ctx, w, 'prerequisites');
      if (anyOfObjects.length > 0) items.push({ line: f.line, p: { anyOfObjects } });
    }
    for (const f of b.takeAll('Science')) {
      const science = ref('science', f.values[0], ctx, w, 'prerequisites');
      if (science !== null) items.push({ line: f.line, p: { science } });
    }
    items.sort((a, c) => a.line - c.line);
    out.push(...items.map((i) => i.p));
    const rest = b.rest(() => 'rules');
    rules.push(...wrap(b.header, rest.rules));
  }
  return out;
}

export function mapObject(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'object', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);
  const extraRules: UnmappedEntryV0[] = [];
  const extraSkin: UnmappedEntryV0[] = [];

  const label = labelText(r.word('DisplayName'), ctx, w);

  const side = r.word('Side');
  const template = side === undefined ? undefined : ctx.sideTemplate?.(side);
  if (!template) report(ctx, w, 'warning', 'unknown-side', `Side ${side ?? '(none)'} matches no PlayerTemplate`);

  const kinds = flagNames(KIND_OF, cur.takeAll('KindOf'), [], ctx, w, 'KindOf');
  const sorting = r.name('EditorSorting', EDITOR_SORTING, 'none');
  const category = kinds.includes('aircraft') ? 'aircraft' : sorting;

  const money = r.int('BuildCost', 0);
  const refund = r.int('RefundValue', 0);
  for (const [key, v] of [['BuildCost', money], ['RefundValue', refund]] as const) {
    if (v < 0 || v > 65535) report(ctx, w, 'error', 'bad-value', `${key} = ${v} is outside 0..65535 (EA reads an unsigned short)`);
  }
  const buildTimeSec = r.real('BuildTime', 1);

  const buildable = r.name('Buildable', BUILDABLE, 'yes') as ObjectEntryV0['buildable'];
  const prereqs = prerequisites(cur, ctx, w, extraRules);
  const buildVariations = refList('object', cur.take('BuildVariations')?.values ?? [], ctx, w, 'buildVariations');
  const commandSet = ref('commandSet', r.word('CommandSet'), ctx, w, 'commandSet');

  const visionRange = r.real('VisionRange', 0);
  const shroud = r.real('ShroudClearingRange', -1);
  const revealToAllRange = r.real('ShroudRevealToAllRange', -1);

  const base: ObjectEntryV0 = {
    id: `zh.${cur.entry.name}`,
    label,
    faction: template?.baseSide ?? 'unknown',
    general: template?.id ?? null,
    category,
    kinds,
    cost: { money, buildTimeSec, refund },
    buildable,
    prerequisites: prereqs,
    buildVariations,
    commandSet,
    // ShroudClearingRange below zero (the constructor's -1) means "use VisionRange" (Object.cpp).
    vision: { range: visionRange, shroudClearRange: shroud < 0 ? visionRange : shroud, revealToAllRange },
    energy: { production: r.int('EnergyProduction', 0), bonus: r.int('EnergyBonus', 0) },
    transportSlots: r.int('TransportSlotCount', 0),
    crush: { crusherLevel: r.int('CrusherLevel', 0), crushableLevel: r.int('CrushableLevel', 255) },
    experience: {
      value: r.ints('ExperienceValue', 4, [0, 0, 0, 0]),
      required: r.ints('ExperienceRequired', 4, [0, 0, 0, 0]),
      trainable: r.bool('IsTrainable', false),
    },
    geometry: {
      shape: r.name('Geometry', GEOMETRY, 'sphere') as ObjectEntryV0['geometry']['shape'],
      majorRadius: r.real('GeometryMajorRadius', 1),
      minorRadius: r.real('GeometryMinorRadius', 1),
      height: r.real('GeometryHeight', 1),
      small: r.bool('GeometryIsSmall', false),
    },
    armorSets: armorSets(cur, ctx, w, extraRules, extraSkin),
    weaponSets: weaponSets(cur, ctx, w),
    locomotorSets: locomotorSets(cur, ctx, w),
    components: [],
    unmapped: [],
  };

  // gen.rules/2: the object natives sit between the sets and the components
  const { components: _components, unmapped: _unmapped, ...head } = base;
  const natives = (ctx.rulesSchema ?? 1) >= 2 ? mapObjectNatives(cur, ctx, w) : null;
  const modules = mapModules(cur, ctx, w);
  const rest = cur.rest(restDomain('object'));
  const unmapped = [...rest.rules, ...extraRules];
  const entry: ObjectEntryV0 | ObjectEntryV2 = natives === null
    ? { ...head, components: modules.components, unmapped }
    : { ...head, ...natives, components: modules.components, unmapped };
  return { entry, skin: [...rest.skin, ...extraSkin, ...modules.skin] };
}
