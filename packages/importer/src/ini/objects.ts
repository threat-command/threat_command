import { blocks } from '@threat-command/formats';
import type { IniBlock, IniDocument, IniField, Vfs } from '@threat-command/formats';
import type { Diagnostic } from '../contracts';
import { diagError, diagWarning } from '../diagnostics';
import { fromIniDiagnostic, readIni, readIniDirectory } from './iniFiles';

/*
 * Object definitions and Zero Hour's inheritance (plan sections 3.4 and 5.2):
 *   - every `Object` starts as a copy of `DefaultThingTemplate` (an `Object` block in Default/Object.ini);
 *   - `ObjectReskin <New> <Old>` copies <Old> entirely and then applies only its own lines;
 *   - draw modules are replaced as a group: an object (or reskin) that declares any `Draw` keeps only its own,
 *     one that declares none keeps what it copied.
 * There is no `ChildObject` in Zero Hour. `Crate.ini` also defines `Object` blocks (the crates), which the game
 * hands to the thing factory after `Object/*`. The full module-by-module replay lives in rules/source.
 */

export const DEFAULT_THING_NAME = 'DefaultThingTemplate';

export interface ThingSource {
  name: string;
  isReskin: boolean;
  /** the `<Old>` of an `ObjectReskin` */
  parent?: string;
  block: IniBlock;
  file: string;
  line: number;
}

export interface ObjectIndex {
  /** the `DefaultThingTemplate` object, when Default/Object.ini was loaded */
  readonly defaultThing: ThingSource | undefined;
  /** every object and reskin in load order, excluding the default template */
  readonly things: readonly ThingSource[];
  readonly diagnostics: readonly Diagnostic[];
  /** case-insensitive lookup */
  get(name: string): ThingSource | undefined;
  /** resolved fields (default, parent, then own; last occurrence of a key wins), keyed by lowercase name */
  fieldsOf(thing: ThingSource): ReadonlyMap<string, IniField>;
  /** the thing's effective `Draw` blocks, in order */
  drawBlocks(thing: ThingSource): readonly IniBlock[];
}

export function buildObjectIndex(docs: readonly IniDocument[]): ObjectIndex {
  const diagnostics: Diagnostic[] = [];
  const byName = new Map<string, ThingSource>();
  const position = new Map<string, number>(); // lowercase name -> slot in `order`
  const order: ThingSource[] = [];

  for (const doc of docs) {
    for (const d of doc.diagnostics) diagnostics.push(fromIniDiagnostic(d));
    for (const block of doc.blocks) {
      const type = block.type.toLowerCase();
      if (type !== 'object' && type !== 'objectreskin') continue;
      const name = block.args[0];
      if (name === undefined) {
        diagnostics.push(diagError('object-without-name', `${block.type} has no name`, { file: doc.file, line: block.line }));
        continue;
      }
      const isReskin = type === 'objectreskin';
      const thing: ThingSource = { name, isReskin, block, file: doc.file, line: block.line };
      if (isReskin) {
        if (block.args[1] === undefined) {
          diagnostics.push(diagError('reskin-without-parent', `ObjectReskin ${name} names no parent`, { file: doc.file, line: block.line }));
        } else {
          thing.parent = block.args[1];
        }
      }
      const key = name.toLowerCase();
      const existingSlot = position.get(key);
      if (existingSlot !== undefined) {
        const prev = order[existingSlot]!;
        diagnostics.push(diagWarning('duplicate-object', `${name} is defined again (first at ${prev.file}:${prev.line}); the later definition replaces it`, { file: doc.file, line: block.line }));
        order[existingSlot] = thing;
      } else {
        position.set(key, order.length);
        order.push(thing);
      }
      byName.set(key, thing);
    }
  }

  const get = (name: string): ThingSource | undefined => byName.get(name.toLowerCase());
  const defaultThing = get(DEFAULT_THING_NAME);
  const things = order.filter((t) => t !== defaultThing);

  // A reskin copies its parent as it stands, so the parent must come first.
  for (const t of things) {
    if (!t.isReskin || t.parent === undefined) continue;
    const parentSlot = position.get(t.parent.toLowerCase());
    if (parentSlot === undefined) {
      diagnostics.push(diagError('reskin-order', `ObjectReskin ${t.name}: parent ${t.parent} is not defined`, { file: t.file, line: t.line }));
    } else if (parentSlot > position.get(t.name.toLowerCase())!) {
      diagnostics.push(diagError('reskin-order', `ObjectReskin ${t.name}: parent ${t.parent} is defined later`, { file: t.file, line: t.line }));
    }
  }

  const fieldCache = new Map<ThingSource, ReadonlyMap<string, IniField>>();
  const drawCache = new Map<ThingSource, readonly IniBlock[]>();

  /** The thing this one copies from: its reskin parent, or the default template. */
  const baseOf = (t: ThingSource): ThingSource | undefined => {
    if (t === defaultThing) return undefined;
    if (t.isReskin && t.parent !== undefined) return get(t.parent) ?? defaultThing;
    return defaultThing;
  };

  const fieldsOf = (t: ThingSource, seen = new Set<ThingSource>()): ReadonlyMap<string, IniField> => {
    const cached = fieldCache.get(t);
    if (cached) return cached;
    if (seen.has(t)) {
      diagnostics.push(diagError('reskin-cycle', `ObjectReskin cycle through ${t.name}`, { file: t.file, line: t.line }));
      return new Map();
    }
    seen.add(t);
    const base = baseOf(t);
    const merged = new Map<string, IniField>(base ? fieldsOf(base, seen) : []);
    for (const e of t.block.entries) if (e.kind === 'field') merged.set(e.key.toLowerCase(), e);
    fieldCache.set(t, merged);
    return merged;
  };

  const drawBlocks = (t: ThingSource, seen = new Set<ThingSource>()): readonly IniBlock[] => {
    const cached = drawCache.get(t);
    if (cached) return cached;
    const own = blocks(t.block, 'Draw');
    let result: readonly IniBlock[] = own;
    if (own.length === 0 && !seen.has(t)) {
      seen.add(t);
      const base = baseOf(t);
      result = base ? drawBlocks(base, seen) : [];
    }
    drawCache.set(t, result);
    return result;
  };

  return { defaultThing, things, diagnostics, get, fieldsOf: (t) => fieldsOf(t), drawBlocks: (t) => drawBlocks(t) };
}

/** `Default/Object.ini` first, then `Object/*.ini` in `INI::loadDirectory` order, then the crates in `Crate.ini`. */
export async function loadObjectDocuments(vfs: Vfs): Promise<IniDocument[]> {
  const docs: IniDocument[] = [];
  const def = await readIni(vfs, 'data/ini/default/object.ini');
  if (def) docs.push(def);
  docs.push(...(await readIniDirectory(vfs, 'data/ini/object/')));
  const crates = await readIni(vfs, 'data/ini/crate.ini');
  if (crates) docs.push(crates);
  return docs;
}

export async function loadObjectIndex(vfs: Vfs): Promise<ObjectIndex> {
  return buildObjectIndex(await loadObjectDocuments(vfs));
}
