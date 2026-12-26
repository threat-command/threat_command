// Reading a release's content index (gen.content-index/0, docs/formats/content-index.md). The index is what the game knows about shipped content before it has any of it.
import { compareEngineVersion, filesOfGroup, formatIssues, isSafePackPath, validateContentIndex } from '@threat-command/packs';
import type { ContentFileV0, ContentIndexV0, ContentUnitV0 } from '@threat-command/packs';

/** The content version this engine reads (`major.minor`). `tools/ship/ship.ts` writes the same value into `index.engine`; a test keeps the two equal. */
export const ENGINE_CONTENT_VERSION = '0.1';

export class ContentIndexError extends Error {
  constructor(message: string) { super(message); this.name = 'ContentIndexError'; }
}

/** The release needs a newer engine than this one: the front door shows a reload prompt rather than guessing (plan 12.1 "Updates and versioning"). */
export class EngineTooOldError extends ContentIndexError {
  constructor(readonly needs: string, readonly have: string) {
    super(`this content release needs engine content version ${needs} or newer; this page has ${have}. Reload the page to get the newer engine.`);
    this.name = 'EngineTooOldError';
  }
}

const dec = new TextDecoder();

export function parseContentIndex(bytes: Uint8Array | string, engine = ENGINE_CONTENT_VERSION): ContentIndexV0 {
  let raw: unknown;
  try { raw = JSON.parse(typeof bytes === 'string' ? bytes : dec.decode(bytes)); } catch { throw new ContentIndexError('the content index is not valid JSON (is the content URL right?)'); }
  const v = validateContentIndex(raw);
  if (!v.ok || v.value === undefined) throw new ContentIndexError(`the content index is invalid:\n${formatIssues(v.errors.slice(0, 6))}`);
  if (compareEngineVersion(v.value.engine, engine) > 0) throw new EngineTooOldError(v.value.engine, engine);
  return v.value;
}

/** Lookups over an index. */
export class IndexView {
  constructor(readonly index: ContentIndexV0) {}

  get version(): string { return this.index.version; }

  file(pack: string, path: string): ContentFileV0 | undefined {
    return isSafePackPath(path) ? this.index.packs[pack]?.[path] : undefined;
  }

  unit(id: string): ContentUnitV0 | undefined { return this.index.units[id]; }

  hasGroup(id: string): boolean { return this.index.groups[id] !== undefined; }

  group(id: string): { pack: string; path: string; file: ContentFileV0 }[] { return filesOfGroup(this.index, id); }

  /** Distinct hashes (with sizes) of some groups. */
  hashesOf(groupIds: readonly string[]): Map<string, number> {
    const out = new Map<string, number>();
    for (const g of groupIds) for (const f of this.group(g)) out.set(f.file.hash, f.file.size);
    return out;
  }

  /** The `core` group plus the groups of the given units: what a match with those units needs before it can start. */
  groupsForUnits(unitIds: readonly string[]): string[] {
    const ids = new Set<string>(this.hasGroup('core') ? ['core'] : []);
    for (const id of unitIds) { const u = this.unit(id); if (u !== undefined) ids.add(u.group); }
    return [...ids];
  }

  /** Every non-optional group of a kind, in index order. */
  groupsOfKind(kind: string): string[] {
    return Object.entries(this.index.groups).filter(([, g]) => g.kind === kind && g.optional !== true).map(([id]) => id);
  }

  /** All distinct hashes of the release, with sizes. */
  allHashes(): Map<string, number> {
    const out = new Map<string, number>();
    for (const files of Object.values(this.index.packs)) for (const f of Object.values(files)) out.set(f.hash, f.size);
    return out;
  }
}
