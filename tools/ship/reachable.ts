// Unit art nothing can show is left out of a release. The page draws a unit only through `unit-bindings.json`: a template's `art`, or the `wreck` it names
// (apps/game/src/games/native2050.ts). So a unit group that no binding names, and whose ids are not ids of the ruleset either, is never asked for. Both lists are read from the
// ruleset the release is built beside, never written by hand. A ruleset object with art of its own id is kept even before it is bound (`npm run content -- bind` binds it from
// the release). Map props (`prop:` groups) are chosen by maps, not by the bindings, and are always kept. The source packs are not touched.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentGroupV0, ContentIndexV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import { sha256 } from './glb';

/** Every unit art id the ruleset at `rulesDir` (content/packs/u2050-rules) can put on screen. */
export function reachableArt(rulesDir: string): Set<string> {
  const read = <T>(name: string): T => JSON.parse(readFileSync(join(rulesDir, name), 'utf8')) as T;
  const objects = read<{ entries: { id: string }[] }>('rules/objects.json').entries;
  const bindings = Object.values(read<{ bindings: Record<string, { art: string; wreck?: string | null }> }>('unit-bindings.json').bindings);
  if (objects.length === 0 || bindings.length === 0) throw new Error(`${rulesDir}: no objects or no bindings; refusing to call every unit unreachable`);
  const out = new Set<string>();
  for (const o of objects) { out.add(o.id); out.add(`${o.id}Wreck`); }
  for (const b of bindings) { out.add(b.art); if (typeof b.wreck === 'string') out.add(b.wreck); }
  return out;
}

export interface Dropped {
  group: string;
  units: string[];
  /** Bytes of the files that left with it: its game-zoom art, and its close-up. */
  bytes: number;
  closeupBytes: number;
}

export interface TrimResult {
  index: ContentIndexV0;
  dropped: Dropped[];
  /** Files the trim rewrote (each pack's units.json and bindings.json), by their new hash. */
  written: Map<string, Uint8Array>;
}

/** The index without the unit groups (and their close-ups) none of whose ids is in `reachable`. `read` gives a shipped file's bytes by hash. Pure. */
export function trimIndex(index: ContentIndexV0, reachable: ReadonlySet<string>, read: (hash: string) => Uint8Array): TrimResult {
  const written = new Map<string, Uint8Array>();
  const members = new Map<string, string[]>();
  for (const [id, u] of Object.entries(index.units)) members.set(u.group, [...(members.get(u.group) ?? []), id]);
  const dead = [...members].filter(([g, ids]) => g.startsWith('unit:') && ids.every((id) => !reachable.has(id))).sort(([a], [b]) => (a < b ? -1 : 1));
  if (dead.length === 0) return { index, dropped: [], written };

  const goneUnits = new Set(dead.flatMap(([, ids]) => ids));
  const goneGroups = new Set<string>();
  for (const [g, ids] of dead) {
    goneGroups.add(g);
    for (const id of ids) { const c = index.units[id]?.closeup; if (c !== undefined) goneGroups.add(c); }
  }
  const keptRefs = new Set(Object.entries(index.groups).filter(([g]) => !goneGroups.has(g)).flatMap(([, g]) => g.files));
  const goneRefs = new Set([...goneGroups].flatMap((g) => index.groups[g]?.files ?? []).filter((ref) => !keptRefs.has(ref)));
  const split = (ref: string): [string, string] => { const i = ref.indexOf(':'); return [ref.slice(0, i), ref.slice(i + 1)]; };
  const sizeOf = (refs: readonly string[]): number => {
    const distinct = new Map<string, number>();
    for (const ref of refs) { const [p, n] = split(ref); const f = index.packs[p]?.[n]; if (f !== undefined) distinct.set(f.hash, f.size); }
    return [...distinct.values()].reduce((a, b) => a + b, 0);
  };

  const groups: Record<string, ContentGroupV0> = Object.fromEntries(Object.entries(index.groups).filter(([g]) => !goneGroups.has(g)));
  const packs: ContentIndexV0['packs'] = {};
  for (const [pack, files] of Object.entries(index.packs)) {
    const out: ContentIndexV0['packs'][string] = {};
    for (const [name, f] of Object.entries(files)) {
      const ref = `${pack}:${name}`;
      if (goneRefs.has(ref)) continue;
      // a file both a dropped and a kept group list was marked with the first of them
      const group = f.group !== undefined && goneGroups.has(f.group) ? Object.keys(groups).find((g) => groups[g]?.files.includes(ref)) : f.group;
      const { group: _was, ...rest } = f;
      out[name] = { ...rest, ...(group !== undefined ? { group } : {}) };
    }
    packs[pack] = out;
  }

  // the pack's own lists must not name a unit whose files are gone
  const rewrite = (pack: string, name: string, edit: (doc: unknown) => boolean): void => {
    const f = packs[pack]?.[name];
    if (f === undefined) return;
    const doc: unknown = JSON.parse(new TextDecoder().decode(read(f.hash)));
    if (!edit(doc)) return;
    const bytes = new TextEncoder().encode(JSON.stringify(doc, null, 2));
    const hash = sha256(bytes);
    written.set(hash, bytes);
    packs[pack]![name] = { ...f, hash, size: bytes.length, derived: true };
  };
  for (const pack of Object.keys(packs)) {
    rewrite(pack, 'units.json', (doc) => {
      const d = doc as UnitsFileV0;
      const before = d.units.length;
      d.units = d.units.filter((u) => !goneUnits.has(u.id));
      return d.units.length !== before;
    });
    rewrite(pack, 'bindings.json', (doc) => {
      const d = doc as SkinBindingsV0;
      const ids = Object.keys(d.bindings).filter((id) => goneUnits.has(id));
      for (const id of ids) delete d.bindings[id];
      return ids.length > 0;
    });
  }
  const core = groups['core'];
  if (core !== undefined) {
    const distinct = new Map<string, number>();
    for (const ref of core.files) { const [p, n] = split(ref); const f = packs[p]?.[n]; if (f !== undefined) distinct.set(f.hash, f.size); }
    groups['core'] = { ...core, bytes: [...distinct.values()].reduce((a, b) => a + b, 0) };
  }

  const trimmed: ContentIndexV0 = { ...index, packs, groups, units: Object.fromEntries(Object.entries(index.units).filter(([id]) => !goneUnits.has(id))) };
  const v = validateContentIndex(trimmed);
  if (!v.ok) throw new Error(`the trimmed index is invalid:\n${v.errors.slice(0, 8).map((e) => `  ${e.path}: ${e.message}`).join('\n')}`);
  const dropped = dead.map(([group, ids]) => {
    const closeups = [...new Set(ids.flatMap((id) => index.units[id]?.closeup ?? []))];
    const own = (gs: readonly string[]): number => sizeOf(gs.flatMap((g) => index.groups[g]?.files ?? []).filter((r) => goneRefs.has(r)));
    return { group, units: ids, bytes: own([group]), closeupBytes: own(closeups) };
  });
  return { index: trimmed, dropped, written };
}
