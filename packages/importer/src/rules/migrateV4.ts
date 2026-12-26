// `threat-command migrate-rules --to 4` (Milestone 6b plan section 6 item 5, decision M6b-D2): a gen.rules/3 pack to gen.rules/4. Lossless by construction, like the
// earlier steps: a v3 pack kept every line the v4 mappers need, verbatim in `unmapped` (or, for the special powers' radius and the creation lists' decals, in
// the skin leftovers), so they run again over them.
//   - the pack-level defaults are `upgradeRulesFileV3` of `@threat-command/packs` (neutral special-power view fields, no purchase sets, an old Chinook that never drops);
//   - the 57 gen.rules/4 module types a v3 pack names with an empty config (`power.spawn`, `container.garrison` ...) are mapped from the lines left in their
//     component's `unmapped`; `ai.chinook` and `body.hive`, which already had a config, gain only the fields the v3 mapper left out; a garrison's fire points
//     need the models' bones (`--data`);
//   - a special power's `DetectionTime`, `ViewObject*` and `ShortcutPower` come from its `unmapped` rows and its `RadiusCursorRadius` from the skin leftovers;
//   - a faction's `PurchaseScienceCommandSetRank*` and `SpecialPowerShortcutCommandSet` come from its `unmapped` rows;
//   - a creation list's `DeliverPayload` blocks become steps, and the decal and visible-object lines of each go from `unmapped` to the skin leftovers.
// With `--data` the result equals a fresh `threat-command import` byte for byte (acceptance criterion 3); without it a garrison has no fire points, with a warning.
// A creation list whose nuggets mix DeliverPayload with others would lose their relative order here; the stock install has none (checked by the real-data test).
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type {
  ComponentV0, FactionEntryV0, ObjectCreationListEntryV2, ObjectEntryV3, RulesFileV3, WeaponEntryV0, RulesFileV4, SkinUnmappedFileV0, SpecialPowerEntryV0, UnmappedEntryV0,
} from '@threat-command/packs';
import { RULES_KINDS_V3, upgradeRulesFileV3 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { BlockCursorImpl } from './cursor';
import type { Child } from './cursor';
import type { BlockCursor, BoneLookup, EntryKind, IdIndex, MapContext, PropertyLedger } from './contracts';
import { FILE_OF_KIND } from './contracts';
import { COMPONENT_MAPPERS_V4, mapComponent } from './map/components/index';
import { COMPONENT_MAPPERS_M3B } from './map/components/m3b';
import { chinookDropFields, hiveFields } from './map/components/m6b';
import { Scope } from './map/components/scope';
import { createSideLookup, factionV4Fields } from './map/factions';
import { mapDeliverPayloadBlock } from './map/objectCreationLists';
import { Reader } from './map/reader';
import type { Where } from './map/reader';
import { specialPowerV4Fields } from './map/specialPowers';
import { mapWeaponV4Fields } from './map/weapons';
import { byKindThenId } from './provenance';

export const MIGRATE_V4_TARGET = 4 as const;

export interface MigrateV4Input {
  /** The gen.rules/3 files by kind (all fourteen). */
  rules: ReadonlyMap<string, RulesFileV3>;
  /** `zh-skin/unmapped.json` of the v3 pack: the special powers' radius and the creation lists' decals move out of it. */
  skin: SkinUnmappedFileV0;
  /**
   * The install's models' bones and the models each object draws (object id to default-state model names), and for a garrison the models of its garrisoned
   * damage states (object id and engine condition names to model names); absent without `--data`.
   */
  geometry?: { bones: BoneLookup; modelsOf: (objectId: string) => readonly string[]; stateModelsOf: (objectId: string, conditions: readonly string[]) => readonly string[] };
}

export interface MigrateV4Result {
  files: Map<string, RulesFileV4>;
  skin: SkinUnmappedFileV0;
  diagnostics: Diagnostic[];
  /** Components of a Milestone 6b type that have no config after the migration although their mapper makes one (always 0). */
  unmappedComponents: number;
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

type Models = { models: () => readonly string[]; stateModels: (conditions: readonly string[]) => readonly string[] };

function migrateComponent(c: ComponentV0, ctx: MapContext, w: Where, m: Models): ComponentV0 {
  // the Milestone 3b types (a bridge, its tower and scaffold, a train) are named by the pack with an empty config and mapped from their leftovers the same way
  if (!(c.type in COMPONENT_MAPPERS_V4) && !(c.type in COMPONENT_MAPPERS_M3B)) return c;
  const { header, entries } = blockOf(c);
  const cur = cursorOver(header, entries);
  if (c.type === 'ai.chinook' || c.type === 'body.hive') {
    // already mapped at schema 3 (the supply fields, the body keys): add the fields the v3 mapper left in the leftovers
    const scope = new Scope(cur, ctx, w, m.models, m.stateModels);
    const extra = c.type === 'ai.chinook' ? chinookDropFields(scope) : hiveFields(scope);
    const left = scope.finish();
    return { key: c.key, type: c.type, config: { ...c.config, ...extra } as unknown as ComponentV0['config'], unmapped: left.length > 0 ? [{ block: header.join(' '), entries: left }] : [] };
  }
  const mapped = mapComponent(c.type, cur, ctx, w, m.models, m.stateModels);
  if (!mapped) return c;
  return { key: c.key, type: c.type, config: mapped.config as unknown as ComponentV0['config'], unmapped: mapped.unmapped };
}

/** `OuterBeamWidth` of the `Draw W3DLaserDraw` block among an object's skin leftovers. */
function laserWidthFromSkin(skin: SkinUnmappedFileV0, id: string): number | undefined {
  const entry = skin.entries.find((e) => e.kind === 'objects' && e.id === id);
  for (const u of entry?.entries ?? []) {
    if (typeof u !== 'object' || !/^Draw\s+W3DLaserDraw\b/i.test(u.block)) continue;
    for (const line of u.entries) {
      const m = typeof line === 'string' ? /^OuterBeamWidth\s+(\S+)/i.exec(line) : null;
      if (m) { const v = Number.parseFloat(m[1]!); return Number.isNaN(v) ? undefined : v; }
    }
  }
  return undefined;
}

export function migrateRulesV3ToV4(input: MigrateV4Input): MigrateV4Result {
  const diagnostics: Diagnostic[] = [];
  const factions = (input.rules.get('factions')?.entries ?? []) as FactionEntryV0[];
  const ctx: MapContext = {
    text: null,
    ids: idIndexOf(input.rules),
    modules: () => undefined,
    diag: (d) => diagnostics.push(d),
    unresolved: () => undefined,
    rulesSchema: 4,
    sideTemplate: createSideLookup(factions),
    ...(input.geometry ? { bones: input.geometry.bones } : {}),
    // the laser objects' W3DLaserDraw blocks are presentation, so a v3 pack keeps them in the skin leftovers
    laserOuterWidth: (name) => laserWidthFromSkin(input.skin, `zh.${name}`),
  };
  const geometry = input.geometry;
  const skinKey = (kind: string, id: string): string => `${kind}\u0000${id}`;
  const skinByKey = new Map(input.skin.entries.map((e) => [skinKey(e.kind, e.id), e]));
  const skinOut = new Map(skinByKey);
  const files = new Map<string, RulesFileV4>();

  for (const kind of RULES_KINDS_V3) {
    const file = input.rules.get(kind);
    if (file === undefined) throw new Error(`migrate-rules --to 4: the gen.rules/3 pack has no ${kind}.json`);
    const up = upgradeRulesFileV3(file);
    const where = (id: string, k: EntryKind): Where => ({ kind: k, name: id.replace(/^zh\./, ''), file: 'migrate' });
    if (kind === 'objects') {
      up.entries = (file.entries as ObjectEntryV3[]).map((o) => {
        // `upgradeRulesFileV3` already gave an old Chinook its zeros; read the stock values from the leftovers over them
        const w = where(o.id, 'object');
        let cache: readonly string[] | undefined;
        const m: Models = {
          models: () => (cache ??= geometry?.modelsOf(o.id) ?? []),
          stateModels: (conditions) => geometry?.stateModelsOf(o.id, conditions) ?? [],
        };
        return { ...o, components: o.components.map((c) => migrateComponent(c, ctx, w, m)) };
      });
    } else if (kind === 'weapons') {
      up.entries = (file.entries as WeaponEntryV0[]).map((e) => {
        const w = where(e.id, 'weapon');
        const cur = cursorOver(['Weapon', e.id], e.unmapped);
        const fields = mapWeaponV4Fields(cur, ctx, w);
        // key order of a fresh import: the v4 fields come before `unmapped`
        const { unmapped: _old, ...head } = e;
        return { ...head, ...fields, unmapped: cur.rest(() => 'rules').rules };
      });
    } else if (kind === 'specialPowers') {
      up.entries = (file.entries as SpecialPowerEntryV0[]).map((e) => {
        const w = where(e.id, 'specialPower');
        const cur = cursorOver(['SpecialPower', e.id], e.unmapped);
        const skinEntry = skinByKey.get(skinKey('specialPowers', e.id));
        const skinCur = cursorOver(['SpecialPower', e.id], skinEntry?.entries ?? []);
        // the radius is the only key of this store that moves out of the skin
        const fields = { ...specialPowerV4Fields(new Reader(cur, ctx, w)), radiusCursorRadius: new Reader(skinCur, ctx, w).real('RadiusCursorRadius', 0) };
        const rules = cur.rest(() => 'rules').rules;
        if (skinEntry !== undefined) {
          const left = skinCur.rest(() => 'skin').skin;
          if (left.length > 0) skinOut.set(skinKey('specialPowers', e.id), { ...skinEntry, entries: left }); else skinOut.delete(skinKey('specialPowers', e.id));
        }
        return { ...e, ...fields, unmapped: rules };
      });
    } else if (kind === 'factions') {
      up.entries = (file.entries as FactionEntryV0[]).map((e) => {
        const w = where(e.id, 'faction');
        const cur = cursorOver(['PlayerTemplate', e.id], e.unmapped);
        const fields = factionV4Fields(new Reader(cur, ctx, w), ctx, w);
        return { ...e, ...fields, unmapped: cur.rest(() => 'rules').rules };
      });
    } else if (kind === 'objectCreationLists') {
      up.entries = (file.entries as ObjectCreationListEntryV2[]).map((e) => {
        if (!e.unmapped.some((u) => typeof u === 'object' && u.block.split(' ')[0]!.toLowerCase() === 'deliverpayload')) return e;
        const w = where(e.id, 'objectCreationList');
        const steps = [...e.steps] as unknown[];
        const rules: UnmappedEntryV0[] = [];
        const skin: UnmappedEntryV0[] = [];
        for (const u of e.unmapped) {
          if (typeof u !== 'object' || u.block.split(' ')[0]!.toLowerCase() !== 'deliverpayload') { rules.push(u); continue; }
          const b = cursorOver(u.block.split(' '), u.entries);
          const r = mapDeliverPayloadBlock(b, ctx, w);
          steps.push(r.step);
          rules.push(...r.rules);
          skin.push(...r.skin);
        }
        if (skin.length > 0) {
          const k = skinKey('objectCreationLists', e.id);
          const old = skinOut.get(k);
          skinOut.set(k, { kind: 'objectCreationLists', id: e.id, entries: [...(old?.entries ?? []), ...skin] });
        }
        return { ...e, steps, unmapped: rules };
      });
    }
    files.set(kind, up);
  }
  if (files.size !== RULES_KINDS_V3.length) throw new Error('migrate-rules --to 4: a kind is missing from the result');

  let unmappedComponents = 0;
  for (const o of (files.get('objects')?.entries ?? []) as ObjectEntryV3[]) {
    for (const c of o.components) {
      // five types have no fields: their config is legitimately empty
      if (c.type in COMPONENT_MAPPERS_V4 && Object.keys(c.config).length === 0 && !EMPTY_BY_DESIGN.has(c.type)) unmappedComponents++;
    }
  }
  if (input.geometry === undefined) {
    diagnostics.push({
      severity: 'warning', code: 'migrate-v4-no-data',
      message: 'no --data: the garrisons\' fire points and station points are absent (they are read from the models\' bones)',
    });
  }
  const skin: SkinUnmappedFileV0 = { schema: input.skin.schema, entries: [...skinOut.values()].sort(byKindThenId) };
  return { files, skin, diagnostics, unmappedComponents };
}

const EMPTY_BY_DESIGN = new Set(['onCreate.specialPower', 'techBuilding', 'commandButtonHunt', 'projectileStream', 'onCreate.preorder']);
