// `threat-command migrate-rules --to 5` (GLA milestone plan section 6 item 5, decision G-D1): a gen.rules/4 pack to gen.rules/5. Lossless by construction, like the earlier steps: a v4 pack kept every
// line the v5 mappers need, verbatim in `unmapped`, so they run again over them.
//   - the pack-level defaults are `upgradeRulesFileV4` of `@threat-command/packs` (the schema literal, `gameData.maxTunnelCapacity` 10);
//   - `gameData.maxTunnelCapacity` is read from the `MaxTunnelCapacity` row in the game data's `unmapped` (`gameDataV5Fields`), and the row goes;
//   - the 24 GLA module types a v4 pack names with an empty config (`ai.worker`, `container.tunnel`, `infiltrate.*` ...) are mapped from the lines left in their component's `unmapped`
//     (`rules/map/components/gla*.ts`); `container.transport` and `body.undead`, which already had a config, gain only the keys the v4 mapper left out; a spawn-point exit's
//     `SpawnPoint*` bones need the models' bones (`--data`);
//   - a weapon's `AllowAttackGarrisonedBldgs` (the M6b seam bug, plan 3.3) moves out of its `unmapped` into the native field;
//   - the skirmish AI: a v4 pack dropped the actions and conditions of the nine GLA kinds (a dropped action has no trace, a condition kept only its EA name), so they cannot be rebuilt
//     from the pack. With `--data` the caller passes the AI file of a fresh gen.rules/5 compile of the install's scripts and it replaces the v4 one; without it the v4 AI stays, with a warning.
// With `--data` the result equals a fresh `threat-command import` byte for byte (acceptance criterion 3); without it a spawn-point exit has no points and the AI is v4's.
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type { ComponentV0, RulesFileV4, RulesFileV5, UnmappedEntryV0, WeaponEntryV0 } from '@threat-command/packs';
import { upgradeRulesFileV4 } from '@threat-command/packs';
import { SIM_COMPONENT_TYPES_V5 } from '@threat-command/packs/sim';
import type { Diagnostic } from '../contracts';
import type { BlockCursor, BoneLookup, EntryKind, IdIndex, MapContext, PropertyLedger } from './contracts';
import { FILE_OF_KIND } from './contracts';
import { BlockCursorImpl } from './cursor';
import type { Child } from './cursor';
import { COMPONENT_MAPPERS_V5, mapComponent } from './map/components/index';
import { nonDefaultTransportKeys, transportKeys, undeadFields } from './map/components/glaB';
import { Scope } from './map/components/scope';
import type { Where } from './map/reader';
import { mapWeaponV5Fields } from './map/weapons';

export const MIGRATE_V5_TARGET = 5 as const;

export interface MigrateV5Input {
  /** The gen.rules/4 files by kind (all fourteen). */
  rules: ReadonlyMap<string, RulesFileV4>;
  /**
   * The install's models' bones and the models each object draws (object id to default-state model names); absent without `--data`. The spawn-point exits read their `SpawnPoint*`
   * bones from them.
   */
  geometry?: { bones: BoneLookup; modelsOf: (objectId: string) => readonly string[] };
  /** The `skirmishAi` file of a fresh gen.rules/5 compile of the install's scripts (`--data`); it replaces the v4 one. */
  skirmishAi?: RulesFileV5;
}

export interface MigrateV5Result {
  files: Map<string, RulesFileV5>;
  diagnostics: Diagnostic[];
  /** Components of a gen.rules/5 type that still have an empty config after the migration (always 0: every mapper writes a full config). */
  pendingComponents: number;
}

/** The 24 GLA types a v4 pack names with an empty config (not `container.transport` and `body.undead`, which already have a config and gain keys). */
const NEEDS_MAPPER: ReadonlySet<string> = new Set((SIM_COMPONENT_TYPES_V5 as readonly string[]).filter((t) => t !== 'container.transport' && t !== 'body.undead'));

const ROW = /^MaxTunnelCapacity\s+(\S+)$/i;

/**
 * `GameData.ini` `MaxTunnelCapacity` (stock 10) out of the game data's leftovers: the native value, and the leftovers without the row. An absent or malformed row gives the stock
 * default and leaves the leftovers as they were.
 */
export function gameDataV5Fields(unmapped: readonly UnmappedEntryV0[]): { maxTunnelCapacity: number; unmapped: UnmappedEntryV0[] } {
  const rest: UnmappedEntryV0[] = [];
  let value: number | null = null;
  for (const u of unmapped) {
    const m = typeof u === 'string' ? ROW.exec(u) : null;
    const n = m === null ? Number.NaN : Number(m[1]);
    if (m !== null && Number.isInteger(n) && n >= 0) value = n;
    else rest.push(u);
  }
  return { maxTunnelCapacity: value ?? 10, unmapped: rest };
}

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

/** The ids the pack defines, for the reference lookups made while remapping. */
function idIndexOf(files: ReadonlyMap<string, { entries: { id: string }[] }>): IdIndex {
  const exact = new Set<string>();
  const folded = new Map<string, string>();
  for (const kind of Object.keys(FILE_OF_KIND) as EntryKind[]) {
    for (const e of files.get(FILE_OF_KIND[kind])?.entries ?? []) {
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

/** A component's single leftover block as a header and its entries. */
function blockOf(c: ComponentV0): { header: string[]; entries: UnmappedEntryV0[] } {
  const block = c.unmapped[0];
  return typeof block === 'object' ? { header: block.block.split(' '), entries: [...block.entries] } : { header: [], entries: [] };
}

function migrateComponent(c: ComponentV0, ctx: MapContext, w: Where, models: () => readonly string[]): ComponentV0 {
  if (c.type === 'container.transport' || c.type === 'body.undead') {
    // already mapped at schema 4 (the contain and body keys): add the keys the v4 mapper left in the leftovers
    const { header, entries } = blockOf(c);
    const scope = new Scope(cursorOver(header, entries), ctx, w, models);
    const extra = c.type === 'container.transport' ? nonDefaultTransportKeys(transportKeys(scope)) : undeadFields(scope);
    const left = scope.finish();
    return { key: c.key, type: c.type, config: { ...c.config, ...extra } as unknown as ComponentV0['config'], unmapped: left.length > 0 ? [{ block: header.join(' '), entries: left }] : [] };
  }
  if (!NEEDS_MAPPER.has(c.type) || !(c.type in COMPONENT_MAPPERS_V5)) return c;
  const { header, entries } = blockOf(c);
  const mapped = mapComponent(c.type, cursorOver(header, entries), ctx, w, models);
  if (!mapped) return c;
  return { key: c.key, type: c.type, config: mapped.config as unknown as ComponentV0['config'], unmapped: mapped.unmapped };
}

export function migrateRulesV4ToV5(input: MigrateV5Input): MigrateV5Result {
  const diagnostics: Diagnostic[] = [];
  const files = new Map<string, RulesFileV5>();
  const ctx: MapContext = {
    text: null,
    ids: idIndexOf(input.rules),
    modules: () => undefined,
    diag: (d) => diagnostics.push(d),
    unresolved: () => undefined,
    rulesSchema: 5,
    ...(input.geometry ? { bones: input.geometry.bones } : {}),
  };
  const where = (id: string, k: EntryKind): Where => ({ kind: k, name: id.replace(/^zh\./, ''), file: 'migrate' });
  let pending = 0;
  for (const [kind, file] of input.rules) {
    const up = upgradeRulesFileV4(file);
    if (kind === 'gameData') {
      // a fresh import writes the capacity before `unmapped`
      files.set(kind, {
        ...up,
        entries: up.entries.map((e) => {
          const { unmapped, maxTunnelCapacity: _default, ...head } = e as unknown as { unmapped: UnmappedEntryV0[]; maxTunnelCapacity: number };
          const fields = gameDataV5Fields(unmapped);
          return { ...head, maxTunnelCapacity: fields.maxTunnelCapacity, unmapped: fields.unmapped };
        }),
      } as unknown as RulesFileV5);
      continue;
    }
    if (kind === 'objects') {
      up.entries = (file.entries as unknown as { id: string; components: ComponentV0[] }[]).map((o) => {
        const w = where(o.id, 'object');
        let cache: readonly string[] | undefined;
        const models = (): readonly string[] => (cache ??= input.geometry?.modelsOf(o.id) ?? []);
        const components = o.components.map((c) => migrateComponent(c, ctx, w, models));
        for (const c of components) if (NEEDS_MAPPER.has(c.type) && Object.keys(c.config).length === 0) pending++;
        return { ...o, components };
      }) as never;
    } else if (kind === 'weapons') {
      up.entries = (file.entries as WeaponEntryV0[]).map((e) => {
        const cur = cursorOver(['Weapon', e.id], e.unmapped);
        const fields = mapWeaponV5Fields(cur, ctx, where(e.id, 'weapon'));
        // key order of a fresh import: the v5 field comes before `unmapped`
        const { unmapped: _old, ...head } = e;
        return { ...head, ...fields, unmapped: cur.rest(() => 'rules').rules };
      }) as never;
    } else if (kind === 'skirmishAi' && input.skirmishAi !== undefined) {
      files.set(kind, input.skirmishAi);
      continue;
    }
    files.set(kind, up);
  }
  if (pending > 0) {
    diagnostics.push({ severity: 'warning', code: 'gla-mappers-pending', message: `${pending} components of the gen.rules/5 GLA module types still have an empty config after the migration` });
  }
  if (input.geometry === undefined) {
    diagnostics.push({
      severity: 'warning', code: 'migrate-v5-no-data',
      message: 'no --data: the spawn-point exits have no SpawnPoint positions (they are read from the models\' bones) and the skirmish AI keeps its gen.rules/4 form (the nine GLA script kinds are recompiled from the install\'s scripts)',
    });
  }
  return { files, diagnostics, pendingComponents: pending };
}
