// Stand-in mappers for the tests of the accounting machinery. They know nothing about Zero Hour fields: a
// "complete" mapper takes a few keys, hands every module and nested block to the cursor and puts the rest
// where the domain function says. A "lazy" mapper reproduces the mistake the ledger exists to catch.
import type { UnmappedEntryV0 } from '@threat-command/packs';
import type { BlockCursor, DomainTable, EntryCursor, EntryKind, Mapper, MapperTable, RulesSource } from '../../src/rules/contracts';

export const KINDS: readonly EntryKind[] = [
  'object', 'weapon', 'armor', 'locomotor', 'upgrade', 'science', 'specialPower', 'commandSet', 'command', 'objectCreationList', 'faction', 'gameData',
  'crateData',
];

/** Presentation keys and blocks of the synthetic data. */
export const skinOnly = (keyOrBlock: string): boolean => /^(voice|sound|unitspecificsounds|damagefx|shadow)/i.test(keyOrBlock);
export const domainOf = (keyOrBlock: string): 'rules' | 'skin' => (skinOnly(keyOrBlock) ? 'skin' : 'rules');

export interface FakeEntry {
  id: string;
  taken: Record<string, string>;
  components?: { key: string; type: string; config: Record<string, string>; unmapped: UnmappedEntryV0[] }[];
  sets?: { header: string; armor: string | null; unmapped: UnmappedEntryV0[] }[];
  unmapped: UnmappedEntryV0[];
}

/** Takes `keys` natively, maps every module and every ArmorSet/WeaponSet through the cursor, sends the rest on. */
export function completeMapper(keys: readonly string[] = []): Mapper {
  return (cur: EntryCursor, ctx) => {
    const skin: UnmappedEntryV0[] = [];
    const out: FakeEntry = { id: `zh.${cur.entry.name}`, taken: {}, unmapped: [] };
    for (const k of keys) {
      const f = cur.take(k);
      if (f) out.taken[k] = f.values.join(' ');
    }
    if (cur.entry.kind === 'object') {
      out.components = [];
      for (const m of cur.entry.modules) {
        const { taken, unmapped } = cur.module(m, m.slot === 'body' ? ['MaxHealth'] : []);
        if (ctx.modules(m.zh)?.domain === 'skin') {
          skin.push(...unmapped);
        } else {
          out.components.push({ key: m.tag, type: m.zh, config: Object.fromEntries(taken.map((t) => [t.key, t.values.join(' ')])), unmapped });
        }
      }
      out.sets = [];
      for (const set of [...cur.blocks('ArmorSet'), ...cur.blocks('WeaponSet')]) out.sets.push(setOf(set, skin));
    }
    const rest = cur.rest(domainOf);
    out.unmapped = rest.rules;
    skin.push(...rest.skin);
    return { entry: out, skin };
  };
}

function setOf(set: BlockCursor, skin: UnmappedEntryV0[]): { header: string; armor: string | null; unmapped: UnmappedEntryV0[] } {
  const armor = set.take('Armor')?.values[0] ?? null;
  const rest = set.rest(domainOf);
  skin.push(...rest.skin);
  return { header: set.header.join(' '), armor, unmapped: rest.rules };
}

/** Like the complete mapper but never calls `rest` on nested blocks (the forgotten-DamageFX mistake). */
export function lazyMapper(keys: readonly string[] = []): Mapper {
  return (cur) => {
    const skin: UnmappedEntryV0[] = [];
    const out: FakeEntry = { id: `zh.${cur.entry.name}`, taken: {}, unmapped: [] };
    for (const k of keys) {
      const f = cur.take(k);
      if (f) out.taken[k] = f.values.join(' ');
    }
    for (const set of [...cur.blocks('ArmorSet'), ...cur.blocks('WeaponSet')]) set.take('Armor'); // looks at the set, never calls rest
    if (cur.entry.kind === 'object') for (const m of cur.entry.modules) cur.module(m, []);
    const rest = cur.rest(domainOf);
    out.unmapped = rest.rules;
    skin.push(...rest.skin);
    return { entry: out, skin };
  };
}

export const mapperTable = (make: (kind: EntryKind) => Mapper): MapperTable =>
  Object.fromEntries(KINDS.map((k) => [k, make(k)])) as unknown as MapperTable;

/** A domain table that lists the given keys per kind (everything else is unknown). */
export function domainTable(keys: Partial<Record<EntryKind, readonly string[]>>, blocks: Partial<Record<EntryKind, readonly string[]>> = {}): DomainTable {
  const rec = (names: readonly string[] | undefined): Record<string, 'native'> => Object.fromEntries((names ?? []).map((n) => [n, 'native' as const]));
  return Object.fromEntries(KINDS.map((k) => [k, { keys: rec(keys[k]), blocks: rec(blocks[k]) }])) as unknown as DomainTable;
}

/** A domain table listing every top-level key and block type found in the source, so nothing counts as unknown. */
export function domainsOfSource(src: RulesSource): DomainTable {
  const keys: Partial<Record<EntryKind, string[]>> = {};
  const blocks: Partial<Record<EntryKind, string[]>> = {};
  for (const e of src.entries) {
    (keys[e.kind] ??= []).push(...e.fields.map((f) => f.node.key));
    (blocks[e.kind] ??= []).push(...e.blocks.map((b) => b.node.type));
  }
  return domainTable(keys, blocks);
}
