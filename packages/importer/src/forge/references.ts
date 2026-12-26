// The reference index: who uses each weapon, armour and locomotor (plan 10.1 and 10.3). "Who uses this" has ONE definition, so the
// game panel and Forge decide clone-or-share against the same graph.
//
// `referenceIndexFromRuleset(rules)`: pure, over the ruleset files (`RulesDocs`). The set slots of objects are the `weaponSet` /
// `armorSet` / `locomotorSet` uses. EVERY other mention is an `other` use, which forces a clone (decision M7-D6): a reference
// field inside a component config (death weapons, creation-list steps ...) and, because a module the engine has not ported yet
// keeps its fields verbatim in `unmapped`, any token of an `unmapped` line that spells the id. The second part is deliberately
// over-inclusive: a false `other` costs one extra clone; a missed one would patch a weapon some other mechanism still fires.
// For a locomotor, a `locomotorSet` use carries its position in the set's `refs` list as `slot` (decimal), so an exporter can
// rebuild the list.
//
// `referenceIndexFromArchive(iniBig)`: the engine's own rules import over ONE `INIZH.big` with no base archives (verified on the
// stock file: 2,114 objects, 363 weapons, 0 unresolved references, no error), then `referenceIndexFromRuleset`. Browser- and
// Node-safe: bytes in, no `fs`.

import { buildVfs, memorySource } from '@threat-command/formats';
import type { RulesDocs } from '@threat-command/packs';
import { moduleRow } from '../rules/moduleMap';
import { buildRuleset } from '../rules/buildRuleset';
import { loadRulesSource } from '../rules/source/loadRulesSource';
import type { RefUse, ReferenceIndex } from './types';

type Kind = 'weapons' | 'armors' | 'locomotors';
const KINDS: readonly Kind[] = ['weapons', 'armors', 'locomotors'];
const NAMESPACE = 'zh.';

const utf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Sorted by (via, object / from, key, slot / field), as `ReferenceIndex` documents. */
export function compareUses(a: RefUse, b: RefUse): number {
  if (a.via !== b.via) return utf16(a.via, b.via);
  if (a.via === 'other' && b.via === 'other') return utf16(a.from, b.from) || utf16(a.field, b.field);
  if (a.via !== 'other' && b.via !== 'other') return utf16(a.object, b.object) || utf16(a.key, b.key) || utf16(a.slot ?? '', b.slot ?? '');
  return 0;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const entriesOf = (rules: RulesDocs, kind: string): readonly Record<string, unknown>[] => (rules[kind]?.entries ?? []).filter(isRecord);

/** `weaponSets[key=K]` style text for an `other` use inside a keyed array. */
const keyed = (name: string, key: string, value: string): string => `${name}[${key}=${value.replace(/[\]\\,]/g, (c) => `\\${c}`)}]`;

export function referenceIndexFromRuleset(rules: RulesDocs): ReferenceIndex {
  const ids: Record<Kind, Set<string>> = { weapons: new Set(), armors: new Set(), locomotors: new Set() };
  /** bare name (no `zh.`) to the kinds that define it, for the `unmapped` token scan */
  const byName = new Map<string, Kind[]>();
  const uses: Record<Kind, Map<string, RefUse[]>> = { weapons: new Map(), armors: new Map(), locomotors: new Map() };
  for (const kind of KINDS) {
    for (const e of entriesOf(rules, kind)) {
      const id = e['id'];
      if (typeof id !== 'string') continue;
      ids[kind].add(id);
      uses[kind].set(id, []);
      if (id.startsWith(NAMESPACE)) {
        const name = id.slice(NAMESPACE.length);
        byName.set(name, [...(byName.get(name) ?? []), kind]);
      }
    }
  }
  const add = (kind: Kind, id: unknown, use: RefUse): void => {
    if (typeof id !== 'string') return;
    uses[kind].get(id)?.push(use);
  };

  // ── set slots of objects ──
  for (const o of entriesOf(rules, 'objects')) {
    const object = o['id'];
    if (typeof object !== 'string') continue;
    for (const ws of Array.isArray(o['weaponSets']) ? o['weaponSets'] : []) {
      if (!isRecord(ws) || typeof ws['key'] !== 'string') continue;
      for (const w of Array.isArray(ws['weapons']) ? ws['weapons'] : []) {
        if (isRecord(w) && typeof w['slot'] === 'string') add('weapons', w['ref'], { via: 'weaponSet', object, key: ws['key'], slot: w['slot'] });
      }
    }
    for (const as of Array.isArray(o['armorSets']) ? o['armorSets'] : []) {
      if (isRecord(as) && typeof as['key'] === 'string') add('armors', as['armor'], { via: 'armorSet', object, key: as['key'] });
    }
    for (const ls of Array.isArray(o['locomotorSets']) ? o['locomotorSets'] : []) {
      if (!isRecord(ls) || typeof ls['set'] !== 'string' || !Array.isArray(ls['refs'])) continue;
      ls['refs'].forEach((ref, i) => add('locomotors', ref, { via: 'locomotorSet', object, key: ls['set'] as string, slot: String(i) }));
    }
  }

  // ── every other mention ──
  for (const kindName of Object.keys(rules)) {
    for (const e of entriesOf(rules, kindName)) {
      const id = e['id'];
      if (typeof id !== 'string') continue;
      const from = `${kindName}:${id}`;
      const found = new Set<string>();
      const hit = (kind: Kind, target: string, field: string): void => {
        if (kindName === kind && id === target) return;   // an entry naming itself is not another user
        const key = `${kind}\u0000${target}\u0000${field}`;
        if (found.has(key)) return;
        found.add(key);
        add(kind, target, { via: 'other', from, field });
      };
      const scanTyped = (value: unknown, field: string): void => {
        if (typeof value === 'string') {
          for (const kind of KINDS) if (ids[kind].has(value)) hit(kind, value, field);
        } else if (Array.isArray(value)) {
          value.forEach((v, i) => scanTyped(v, `${field}[${i}]`));
        } else if (isRecord(value)) {
          for (const [k, v] of Object.entries(value)) scanTyped(v, field === '' ? k : `${field}.${k}`);
        }
      };
      const scanUnmapped = (entries: unknown, field: string): void => {
        if (!Array.isArray(entries)) return;
        for (const entry of entries) {
          if (typeof entry === 'string') {
            for (const token of entry.split(' ')) {
              for (const kind of byName.get(token) ?? []) hit(kind, NAMESPACE + token, field);
            }
          } else if (isRecord(entry)) {
            for (const token of String(entry['block'] ?? '').split(' ')) {
              for (const kind of byName.get(token) ?? []) hit(kind, NAMESPACE + token, field);
            }
            scanUnmapped(entry['entries'], field);
          }
        }
      };

      scanUnmapped(e['unmapped'], 'unmapped');
      if (kindName === 'objects') {
        for (const ws of Array.isArray(e['weaponSets']) ? e['weaponSets'] : []) {
          if (isRecord(ws) && typeof ws['key'] === 'string') scanUnmapped(ws['unmapped'], `${keyed('weaponSets', 'key', ws['key'])}.unmapped`);
        }
        for (const c of Array.isArray(e['components']) ? e['components'] : []) {
          if (!isRecord(c) || typeof c['key'] !== 'string') continue;
          const base = keyed('components', 'key', c['key']);
          scanTyped(c['config'], `${base}.config`);
          scanUnmapped(c['unmapped'], `${base}.unmapped`);
        }
      } else if (kindName !== 'weapons' && kindName !== 'armors' && kindName !== 'locomotors') {
        // creation-list steps and any other typed field of the remaining kinds
        for (const [k, v] of Object.entries(e)) if (k !== 'id' && k !== 'unmapped') scanTyped(v, k);
      }
    }
  }

  const finish = (kind: Kind): Record<string, RefUse[]> => {
    const out: Record<string, RefUse[]> = {};
    for (const id of [...uses[kind].keys()].sort(utf16)) out[id] = [...uses[kind].get(id)!].sort(compareUses);
    return out;
  };
  return { schema: 'gen.ref-index/0', weapons: finish('weapons'), armors: finish('armors'), locomotors: finish('locomotors') };
}

/**
 * The engine's rules import over one archive: the VFS holds only `iniBig`, the mappers run without text, scripts or model bones
 * (dock geometry stays null; no reference depends on it). Returns the ruleset files by kind. Needs `INIZH.big` only, not the install.
 */
export async function rulesDocsFromArchive(iniBig: Uint8Array): Promise<RulesDocs> {
  const vfs = await buildVfs([{ name: 'INIZH.big', source: memorySource(iniBig) }]);
  const rulesSource = await loadRulesSource(vfs, moduleRow);
  const build = buildRuleset(rulesSource, { text: null, modules: moduleRow, generator: { name: 'forge-bridge', version: '1' } });
  const docs: Record<string, { schema: string; entries: readonly unknown[] }> = {};
  for (const [kind, file] of build.files) docs[kind] = { schema: file.schema, entries: file.entries };
  return docs;
}

export async function referenceIndexFromArchive(iniBig: Uint8Array): Promise<ReferenceIndex> {
  return referenceIndexFromRuleset(await rulesDocsFromArchive(iniBig));
}
