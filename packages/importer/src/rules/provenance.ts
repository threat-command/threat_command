// provenance.json: where each ruleset entry came from. Engine code never reads it (plan section 6.7). WP-A.
import { RULES_KINDS_V3 } from '@threat-command/packs';
import type { ProvenanceEntryV0, ProvenanceFileV0 } from '@threat-command/packs';
import { FILE_OF_KIND } from './contracts';
import type { ResolvedEntry } from './contracts';

/** Kind in file-list order (`RULES_KINDS`), then id in UTF-16 order: the order the validators require. */
export const byKindThenId = (a: { kind: string; id: string }, b: { kind: string; id: string }): number =>
  RULES_KINDS_V3.indexOf(a.kind as never) - RULES_KINDS_V3.indexOf(b.kind as never) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * `componentKeys` are the module tags the mapper turned into components; modules routed to the skin are
 * not components and are left out. Null (a kind without components) gives an empty list.
 */
export function provenanceEntry(entry: ResolvedEntry, id: string, componentKeys: ReadonlySet<string> | null): ProvenanceEntryV0 {
  return {
    kind: FILE_OF_KIND[entry.kind],
    id,
    file: entry.source.file,
    line: entry.source.line,
    endLine: entry.source.endLine,
    copiedFrom: entry.copiedFrom,
    redefinedAt: entry.redefinedAt.map((r) => ({ file: r.file, line: r.line })),
    components: componentKeys === null
      ? []
      : entry.modules
        .filter((m) => componentKeys.has(m.tag))
        .map((m) => ({ key: m.tag, file: m.block.file, line: m.block.node.line, sourceType: m.zh })),
  };
}

export function provenanceFile(entries: readonly ProvenanceEntryV0[]): ProvenanceFileV0 {
  return { schema: 'gen.provenance/0', entries: [...entries].sort(byKindThenId) };
}
