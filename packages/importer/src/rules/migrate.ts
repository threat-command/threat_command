// `threat-command migrate-rules`: gen.rules/0 packs to gen.rules/1 (plan section 9.2 item 6, decision D2). Lossless by
// construction: a v0 pack kept every source line verbatim (in `unmapped`), so the v1 mappers can run again over them.
// A v0 component's `unmapped` block is turned back into a module cursor and handed to the same component mapper the
// importer uses; a v0 weapon or locomotor's leftover lines go through the same extras mappers. The result equals a
// fresh v1 import of the same install byte for byte, except for what v0 never recorded: the `gameData` kind (GameData
// and AIData were not imported), which the caller supplies from the install when it has one.
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type {
  ComponentV0, LocomotorEntryV0, ObjectEntryV0, ProvenanceEntryV0, ProvenanceFileV0, RulesFileV0, RulesKindV0, UnmappedEntryV0, WeaponEntryV0,
} from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { BlockCursorImpl } from './cursor';
import type { Child } from './cursor';
import type { BlockCursor, EntryKind, IdIndex, MapContext, PropertyLedger } from './contracts';
import { FILE_OF_KIND } from './contracts';
import { mapComponent, componentMapperFor } from './map/components/index';
import { restDomain } from './map/domains';
import { mapLocomotorExtras } from './map/locomotors';
import { mapWeaponExtras } from './map/weapons';
import type { Where } from './map/reader';

/** The rules kinds a v0 pack has (the eleven of M2); v1 adds `gameData`. */
export const V0_KINDS: readonly RulesKindV0[] = [
  'objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands',
  'objectCreationLists', 'factions',
];

const NULL_LEDGER: PropertyLedger = {
  mark: () => undefined,
  summary: () => ({ total: 0, by: { native: 0, unmapped: 0, skin: 0, superseded: 0 }, unaccounted: [] }),
};

/** A verbatim line or block back into the parser's shapes (tokens never contain spaces, so splitting is lossless). */
function toEntry(e: UnmappedEntryV0): IniEntry {
  if (typeof e === 'string') {
    const [key = '', ...values] = e.split(' ');
    const field: IniField = { kind: 'field', key, values, line: 0 };
    return field;
  }
  const [type = '', ...args] = e.block.split(' ');
  const block: IniBlock = { kind: 'block', type, args, line: 0, endLine: 0, entries: e.entries.map(toEntry) };
  return block;
}

function cursorOver(header: readonly string[], entries: readonly UnmappedEntryV0[]): BlockCursor {
  const children: Child[] = entries.map((e) => ({ node: toEntry(e), file: 'migrate' }));
  return new BlockCursorImpl(header, children, NULL_LEDGER);
}

/** The ids a v0 pack defines, for reference lookups made while remapping. */
function idIndexOf(files: ReadonlyMap<RulesKindV0, RulesFileV0>): IdIndex {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const kind of Object.keys(FILE_OF_KIND) as EntryKind[]) {
    for (const e of files.get(FILE_OF_KIND[kind] as RulesKindV0)?.entries ?? []) {
      const name = e.id.startsWith('zh.') ? e.id.slice(3) : e.id;
      exact.add(`${kind}:${name}`);
      if (!folded.has(`${kind}:${name.toLowerCase()}`)) folded.set(`${kind}:${name.toLowerCase()}`, name);
    }
  }
  return {
    has: (kind, name) => exact.has(`${kind}:${name}`),
    caseInsensitive: (kind, name) => folded.get(`${kind}:${name.toLowerCase()}`),
  };
}

function migrateComponent(c: ComponentV0, ctx: MapContext, w: Where): ComponentV0 {
  if (!componentMapperFor(c.type)) return c;
  const block = c.unmapped[0];
  const header = typeof block === 'object' ? block.block.split(' ') : [];
  const entries: UnmappedEntryV0[] = typeof block === 'object' ? [...block.entries] : [];
  // v0 consumed these two keys into the config; the mapper reads them from the block, so hand them back
  if (c.type.startsWith('body.')) {
    const cfg = c.config as { maxHealth?: number; initialHealth?: number };
    entries.push(`MaxHealth ${cfg.maxHealth ?? 0}`, `InitialHealth ${cfg.initialHealth ?? 0}`);
  }
  const mapped = mapComponent(c.type, cursorOver(header, entries), ctx, w);
  if (!mapped) return c;
  return { key: c.key, type: c.type, config: mapped.config as unknown as ComponentV0['config'], unmapped: mapped.unmapped };
}

export interface MigrateInput {
  /** the v0 rules files by kind (the eleven) */
  rules: ReadonlyMap<RulesKindV0, RulesFileV0>;
}

export interface MigrateResult {
  /** gen.rules/1 files for the eleven kinds, entries in their original order */
  files: Map<RulesKindV0, RulesFileV0>;
  diagnostics: Diagnostic[];
}

/** Remaps every entry of the eleven v0 files. `gameData` is not here: v0 never held it. */
export function migrateRules(input: MigrateInput): MigrateResult {
  const diagnostics: Diagnostic[] = [];
  const ids = idIndexOf(input.rules);
  const ctx: MapContext = {
    text: null,
    ids,
    modules: () => undefined,
    diag: (d) => diagnostics.push(d),
    unresolved: () => undefined,
    rulesSchema: 1,
  };
  const files = new Map<RulesKindV0, RulesFileV0>();
  for (const kind of V0_KINDS) {
    const file = input.rules.get(kind);
    if (!file) throw new Error(`migrate-rules: the v0 pack has no rules/${kind}.json`);
    let entries: { id: string }[] = file.entries;
    if (kind === 'objects') {
      entries = (file.entries as ObjectEntryV0[]).map((e) => {
        const w: Where = { kind: 'object', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
        return { ...e, components: e.components.map((c) => migrateComponent(c, ctx, w)) };
      });
    } else if (kind === 'weapons') {
      entries = (file.entries as unknown as WeaponEntryV0[]).map((e) => {
        const w: Where = { kind: 'weapon', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
        const cur = cursorOver(['Weapon', e.id], e.unmapped);
        const extras = mapWeaponExtras(cur, ctx, w);
        const { unmapped: _old, ...head } = e;   // key order is part of the bytes: the extras come before `unmapped`, as in a fresh import
        return { ...head, ...extras, unmapped: cur.rest(restDomain('weapon')).rules };
      });
    } else if (kind === 'locomotors') {
      entries = (file.entries as unknown as LocomotorEntryV0[]).map((e) => {
        const w: Where = { kind: 'locomotor', name: e.id.replace(/^zh\./, ''), file: 'migrate' };
        const cur = cursorOver(['Locomotor', e.id], e.unmapped);
        const extras = mapLocomotorExtras(cur, ctx, w);
        const { unmapped: _old, ...head } = e;
        return { ...head, ...extras, unmapped: cur.rest(restDomain('locomotor')).rules };
      });
    }
    files.set(kind, { schema: 'gen.rules/1', kind, entries });
  }
  return { files, diagnostics };
}

/** v0 provenance plus the entry of the (new) gameData kind, kept sorted by kind then id. */
export function migrateProvenance(v0: ProvenanceFileV0, extra: readonly ProvenanceEntryV0[]): ProvenanceFileV0 {
  return { schema: v0.schema, entries: [...v0.entries, ...extra] };
}
