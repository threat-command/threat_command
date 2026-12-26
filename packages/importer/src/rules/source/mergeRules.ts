// How repeated top-level fields of one entry combine (plan section 6.2). Derived from the EA parse function
// of each key: a parser that overwrites its target is `last`; one that accumulates is `sequence`; the
// BitFlags/bit-string parsers replace on a plain list and modify on `+X`/`-X`; `Locomotor` is keyed by its
// set name; the per-veterancy FX/OCL/exhaust pairs have an "all levels" key that resets every level and a
// "one level" key that sets one. Browser-safe.
import type { IniField } from '@threat-command/formats';
import type { EntryKind, Sourced } from '../contracts';

export type MergeRule =
  | { kind: 'last' }
  /** every occurrence is kept, in order (the parser appends) */
  | { kind: 'sequence' }
  /** one winner per lowercase join of the first `width` values */
  | { kind: 'keyed'; width: number }
  /** BitFlags / parseBitString: a plain list replaces everything before it, `+X`/`-X` modify */
  | { kind: 'bitflags' }
  /** `all` resets the whole family (including per-level lines before it); `level` sets one level (values[0]) */
  | { kind: 'vet'; family: string; scope: 'all' | 'level' };

const LAST: MergeRule = { kind: 'last' };
const BITFLAGS: MergeRule = { kind: 'bitflags' };
const SEQUENCE: MergeRule = { kind: 'sequence' };

const OBJECT_RULES: Readonly<Record<string, MergeRule>> = {
  kindof: BITFLAGS,
  shadow: BITFLAGS, // parseBitString8
  locomotor: { kind: 'keyed', width: 1 }, // AIUpdateModuleData::parseLocomotorSet: one entry per set name
};

const vet = (family: string, scope: 'all' | 'level'): MergeRule => ({ kind: 'vet', family, scope });
const WEAPON_RULES: Readonly<Record<string, MergeRule>> = {
  radiusdamageaffects: BITFLAGS,
  projectilecollideswith: BITFLAGS,
  weaponbonus: { kind: 'keyed', width: 2 }, // WeaponBonusSet: one slot per (condition, field)
  scattertarget: SEQUENCE, // appends a point to a vector
  firefx: vet('fireFX', 'all'),
  veterancyfirefx: vet('fireFX', 'level'),
  projectiledetonationfx: vet('detonationFX', 'all'),
  veterancyprojectiledetonationfx: vet('detonationFX', 'level'),
  fireocl: vet('fireOCL', 'all'),
  veterancyfireocl: vet('fireOCL', 'level'),
  projectiledetonationocl: vet('detonationOCL', 'all'),
  veterancyprojectiledetonationocl: vet('detonationOCL', 'level'),
  projectileexhaust: vet('exhaust', 'all'),
  veterancyprojectileexhaust: vet('exhaust', 'level'),
};

const BY_KIND: { readonly [K in EntryKind]: Readonly<Record<string, MergeRule>> } = {
  object: OBJECT_RULES,
  weapon: WEAPON_RULES,
  armor: { armor: SEQUENCE }, // order matters: DEFAULT sets every type at that point
  locomotor: {},
  upgrade: {},
  science: {},
  specialPower: {},
  commandSet: {},
  command: { options: BITFLAGS },
  objectCreationList: {},
  faction: {},
  gameData: { weaponbonus: { kind: 'keyed', width: 2 } }, // the global WeaponBonus table: one slot per (condition, field)
  crateData: { crateobject: SEQUENCE }, // CrateObject NAME CHANCE: parseCrateCreationEntry appends to the weighted list
};

/** The rule for a top-level field key of an entry of `kind` (case-insensitive). */
export function mergeRuleFor(kind: EntryKind, key: string): MergeRule {
  return BY_KIND[kind][key.toLowerCase()] ?? LAST;
}

/** True when a bit-string line replaces earlier lines (anything but `+X`/`-X` first token; `NONE` and empty included). */
export function replacesBitFlags(values: readonly string[]): boolean {
  const first = values[0];
  return first === undefined || !(first.startsWith('+') || first.startsWith('-'));
}

/**
 * Folds bit-string lines in order into the set of names they leave: a plain list replaces (`NONE` clears),
 * `+X` adds, `-X` removes. Names are upper-cased (EA compares them with stricmp).
 */
export function foldBitFlags(lines: readonly (readonly string[])[]): Set<string> {
  let set = new Set<string>();
  for (const values of lines) {
    if (replacesBitFlags(values)) set = new Set<string>();
    for (const raw of values) {
      if (raw.toUpperCase() === 'NONE') continue;
      if (raw.startsWith('+')) set.add(raw.slice(1).toUpperCase());
      else if (raw.startsWith('-')) set.delete(raw.slice(1).toUpperCase());
      else set.add(raw.toUpperCase());
    }
  }
  return set;
}

/**
 * Merges `incoming` into `list` (the entry's effective fields so far) according to the rule of its key.
 * Every field that stops being effective is passed to `dropped`, which is how the ledger learns about it.
 */
export function mergeField(
  kind: EntryKind,
  list: Sourced<IniField>[],
  incoming: Sourced<IniField>,
  dropped: (f: Sourced<IniField>) => void,
): void {
  const rule = mergeRuleFor(kind, incoming.node.key);
  const key = incoming.node.key.toLowerCase();
  const remove = (pred: (f: Sourced<IniField>) => boolean): void => {
    for (let i = list.length - 1; i >= 0; i--) {
      const f = list[i]!;
      if (pred(f)) {
        list.splice(i, 1);
        dropped(f);
      }
    }
  };
  const sameKey = (f: Sourced<IniField>): boolean => f.node.key.toLowerCase() === key;

  switch (rule.kind) {
    case 'last':
      remove(sameKey);
      break;
    case 'sequence':
      break;
    case 'keyed': {
      const slot = (f: Sourced<IniField>): string => f.node.values.slice(0, rule.width).join(' ').toLowerCase();
      const mine = slot(incoming);
      remove((f) => sameKey(f) && slot(f) === mine);
      break;
    }
    case 'bitflags':
      if (replacesBitFlags(incoming.node.values)) remove(sameKey);
      break;
    case 'vet': {
      const inFamily = (f: Sourced<IniField>): boolean => {
        const r = mergeRuleFor(kind, f.node.key);
        return r.kind === 'vet' && r.family === rule.family;
      };
      if (rule.scope === 'all') {
        remove(inFamily);
      } else {
        const level = (incoming.node.values[0] ?? '').toLowerCase();
        remove((f) => sameKey(f) && (f.node.values[0] ?? '').toLowerCase() === level);
      }
      break;
    }
  }
  list.push(incoming);
}
