// Loads every rules store from the VFS and replays Zero Hour's load semantics (plan section 6.2). WP-A.
import type { IniBlock, Vfs } from '@threat-command/formats';
import type { Diagnostic } from '../../contracts';
import { AI_DATA_INI_SYNTAX, fromIniDiagnostic, readIni } from '../../ini/iniFiles';
import { FILE_OF_KIND } from '../contracts';
import type { EntryKind, ModuleLookup, PropertyRef, ResolvedEntry, RulesSource } from '../contracts';
import { DiagnosticSink, SupersededSet, forEachField } from './collector';
import { globalsLoadOrder, rulesLoadOrder } from './iniOrder';
import { ObjectStore } from './resolveObjects';
import { GAME_DATA_NAME, STORE_OF_BLOCK, SimpleStores } from './stores';

/** Kind order of `RulesSource.entries` (the order of `EntryKind` in the contract). */
const KIND_ORDER: readonly EntryKind[] = Object.keys(FILE_OF_KIND) as EntryKind[];

const byUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export async function loadRulesSource(vfs: Vfs, modules: ModuleLookup): Promise<RulesSource> {
  const sink = new DiagnosticSink();
  const superseded = new SupersededSet();
  const objects = new ObjectStore(modules, sink, superseded);
  const stores = new SimpleStores(sink, superseded);
  const properties: PropertyRef[] = [];
  const outOfScope = new Map<string, { file: string; type: string; count: number; line: number }>();

  const addProperties = (block: IniBlock, file: string, store: string): void => {
    forEachField(block, (f) => properties.push({ file, line: f.line, key: f.key, store }));
  };

  for (const path of [...globalsLoadOrder(vfs), ...rulesLoadOrder(vfs)]) {
    const doc = await readIni(vfs, path, path.endsWith('/aidata.ini') ? AI_DATA_INI_SYNTAX : undefined);
    if (!doc) continue;
    for (const d of doc.diagnostics) sink.list.push(fromIniDiagnostic(d));

    for (const block of doc.blocks) {
      const type = block.type.toLowerCase();
      const name = type === 'gamedata' ? GAME_DATA_NAME : block.args[0];

      if (type === 'rank') {
        addProperties(block, doc.file, 'gameData');
        stores.defineRank(block, doc.file);
        continue;
      }

      if (type === 'aidata') {
        addProperties(block, doc.file, 'gameData');
        stores.defineAiData(block, doc.file);
        continue;
      }

      if (type === 'object' || type === 'objectreskin') {
        if (name === undefined) {
          sink.error('object-without-name', `${block.type} has no name`, doc.file, block.line);
          continue;
        }
        let reskinOf: string | null = null;
        if (type === 'objectreskin') {
          reskinOf = block.args[1] ?? null;
          if (reskinOf === null) {
            sink.error('reskin-without-parent', `ObjectReskin ${name} names no parent`, doc.file, block.line);
            continue;
          }
        }
        addProperties(block, doc.file, 'object');
        objects.define({ name, reskinOf, block, file: doc.file });
        continue;
      }

      const kind = STORE_OF_BLOCK[type];
      if (kind === undefined) {
        const key = `${doc.file}\u0000${type}`;
        const seen = outOfScope.get(key);
        if (seen) seen.count++;
        else outOfScope.set(key, { file: doc.file, type: block.type, count: 1, line: block.line });
        continue;
      }
      if (name === undefined) {
        sink.error('entry-without-name', `${block.type} has no name`, doc.file, block.line);
        continue;
      }
      addProperties(block, doc.file, kind);
      stores.define(kind, name, block, doc.file);
    }
  }

  for (const o of outOfScope.values()) {
    sink.info('out-of-scope-blocks', `${o.count} ${o.type} block${o.count === 1 ? '' : 's'} in ${o.file} not loaded in this milestone`, o.file, o.line);
  }

  const entries: ResolvedEntry[] = [...objects.entries(), ...stores.entries()];
  entries.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || byUtf16(a.name, b.name));
  return { entries, properties, superseded: superseded.list(), diagnostics: sink.list as Diagnostic[] };
}
