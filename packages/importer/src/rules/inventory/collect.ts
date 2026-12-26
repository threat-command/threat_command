// Behaviour-module inventory: usage counts from the resolved data joined with MODULE_MAP (plan section 6.1). Browser-safe.
import type { DomainTable, Inventory, KeyDomain, InventoryRow, ModuleLookup, ModuleSlot, ResolvedEntry, RulesSource } from '../contracts';
import { FILE_OF_KIND } from '../contracts';
import { DOMAINS } from '../map/index';
import { playableFactions, reachability, usaChinaFactions } from './reach';

export interface InventoryOptions {
  generator?: string;
  profile?: string;
  /** Domain classification of field keys; WP-B's `DOMAINS` by default. Injectable so the `unknown` path is testable. */
  domains?: DomainTable;
}

export const SLOT_KEYWORD: { readonly [S in ModuleSlot]: string } = { behavior: 'Behavior', body: 'Body', draw: 'Draw', clientUpdate: 'ClientUpdate' };
const SLOT_ORDER: readonly ModuleSlot[] = ['behavior', 'body', 'draw', 'clientUpdate'];

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function collectInventory(source: RulesSource, modules: ModuleLookup, fingerprint: string, opts: InventoryOptions = {}): Inventory {
  const domains = opts.domains ?? DOMAINS;
  const objects = source.entries.filter((e) => e.kind === 'object');

  const reach = reachability(source);
  const reachAll = reach(playableFactions(source));
  const reachUsaChina = reach(usaChinaFactions(source));

  interface Acc { slot: ModuleSlot; declarations: number; declaring: Set<string>; effective: Set<string>; allPlayable: Set<string>; usaChina: Set<string> }
  const acc = new Map<string, Acc>();
  const slotsSeen = new Map<ModuleSlot, Set<string>>();
  for (const o of objects) {
    for (const m of o.modules) {
      let a = acc.get(m.zh);
      if (!a) acc.set(m.zh, (a = { slot: m.slot, declarations: 0, declaring: new Set(), effective: new Set(), allPlayable: new Set(), usaChina: new Set() }));
      if (!m.inherited) {
        a.declarations++;
        a.declaring.add(o.name);
      }
      a.effective.add(o.name);
      if (reachAll.has(o)) a.allPlayable.add(o.name);
      if (reachUsaChina.has(o)) a.usaChina.add(o.name);
      let s = slotsSeen.get(m.slot);
      if (!s) slotsSeen.set(m.slot, (s = new Set()));
      s.add(m.zh);
    }
  }

  const rows: InventoryRow[] = [...acc]
    .map(([zh, a]): InventoryRow => ({
      zh, slot: a.slot, declarations: a.declarations, objects: [...a.declaring].sort(cmp), effectiveObjects: a.effective.size,
      reachable: { allPlayable: a.allPlayable.size, usaChina: a.usaChina.size }, row: modules(zh),
    }))
    .sort((x, y) => y.declarations - x.declarations || cmp(x.zh, y.zh));
  const missingRows = rows.filter((r) => r.row === undefined).map((r) => r.zh).sort(cmp);

  // field keys and block types per store, over effective entries
  const counts = new Map<string, number>();
  const bump = (kind: string, block: boolean, key: string): void => {
    const k = `${kind}\0${block ? 1 : 0}\0${key}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  };
  for (const e of source.entries) {
    for (const f of e.fields) bump(e.kind, false, f.node.key);
    for (const b of e.blocks) bump(e.kind, true, b.node.type);
    for (const m of e.modules) bump(e.kind, true, SLOT_KEYWORD[m.slot]);
  }
  const kindOrder = Object.keys(FILE_OF_KIND);
  const fieldKeys = [...counts]
    .map(([k, count]) => {
      const [store, flag, key] = k.split('\0') as [string, string, string];
      const block = flag === '1';
      const table = domains[store as keyof DomainTable];
      const rec = table ? (block ? table.blocks : table.keys) : undefined;
      const domain: KeyDomain | 'unknown' = rec && Object.hasOwn(rec, key) ? (rec[key] as KeyDomain) : 'unknown';
      return { store, key, block, count, domain };
    })
    .sort((x, y) => kindOrder.indexOf(x.store) - kindOrder.indexOf(y.store) || Number(x.block) - Number(y.block) || y.count - x.count || cmp(x.key, y.key));

  const totals: Record<string, number> = {};
  for (const kind of kindOrder) totals[FILE_OF_KIND[kind as keyof typeof FILE_OF_KIND]] = source.entries.filter((e) => e.kind === kind).length;
  totals.propertyLines = source.properties.length;
  totals.supersededLines = source.superseded.length;
  totals.moduleTypesUsed = rows.length;
  totals.moduleDeclarations = rows.reduce((n, r) => n + r.declarations, 0);
  for (const slot of SLOT_ORDER) {
    totals[`moduleTypes${SLOT_KEYWORD[slot]}`] = slotsSeen.get(slot)?.size ?? 0;
    totals[`moduleDeclarations${SLOT_KEYWORD[slot]}`] = rows.filter((r) => r.slot === slot).reduce((n, r) => n + r.declarations, 0);
  }
  totals.moduleTypesWithoutRow = missingRows.length;
  totals.playableFactions = playableFactions(source).length;
  const countObjects = (set: ReadonlySet<ResolvedEntry>): number => objects.filter((o) => set.has(o)).length;
  totals.reachableObjectsAllPlayable = countObjects(reachAll);
  totals.reachableObjectsUsaChina = countObjects(reachUsaChina);
  const nonDraw = (pick: (r: InventoryRow) => number): number => rows.filter((r) => r.slot !== 'draw' && pick(r) > 0).length;
  totals.reachableModuleTypesAllPlayable = nonDraw((r) => r.reachable.allPlayable);
  totals.reachableModuleTypesUsaChina = nonDraw((r) => r.reachable.usaChina);
  totals.fieldKeysUnknown = fieldKeys.filter((f) => f.domain === 'unknown').length;

  return { fingerprint, generator: opts.generator ?? 'threat-command inventory', profile: opts.profile ?? 'stock', totals, rows, fieldKeys, missingRows };
}
