// Entry and block cursors: the only way mappers read resolved entries, so the ledger sees every read. WP-A.
//
// A cursor holds the children of a block (fields and nested blocks, each with the file it came from). A
// mapper `take`s the fields it maps to native fields, asks for child blocks with `blocks`, and finally calls
// `rest` on every cursor it opened: whatever is left goes verbatim into `unmapped` (rules) or the skin
// leftovers. A line nobody takes and nobody passes to `rest` stays unaccounted, which is how the import
// notices a mapper that forgets something.
import type { IniBlock, IniEntry, IniField } from '@threat-command/formats';
import type { UnmappedBlockV0, UnmappedEntryV0 } from '@threat-command/packs';
import type { BlockCursor, EntryCursor, ModuleLookup, PropertyLedger, ResolvedEntry, ResolvedModule } from './contracts';
import { forEachField } from './source/collector';

export interface Child {
  node: IniEntry;
  file: string;
}

type DomainFn = (keyOrBlockType: string, isBlock: boolean) => 'rules' | 'skin';

/** "MaxHealth 480.0": the field's tokens joined by single spaces (lossless at token level). */
export const fieldText = (f: IniField): string => [f.key, ...f.values].join(' ');
const headerText = (b: IniBlock): string => [b.type, ...b.args].join(' ');

/** A block verbatim, nested blocks included. */
export function blockEntry(b: IniBlock): UnmappedBlockV0 {
  return { block: headerText(b), entries: b.entries.map((e) => (e.kind === 'field' ? fieldText(e) : blockEntry(e))) };
}

export class BlockCursorImpl implements BlockCursor {
  /** fields taken or passed to `rest`, and child blocks claimed by `blocks` or `rest` */
  protected readonly done = new Set<IniEntry>();
  private readonly claimed = new Map<IniBlock, BlockCursorImpl>();

  constructor(
    readonly header: readonly string[],
    protected readonly children: readonly Child[],
    protected readonly ledger: PropertyLedger,
  ) {}

  take(key: string): IniField | undefined {
    const k = key.toLowerCase();
    for (let i = this.children.length - 1; i >= 0; i--) {
      const c = this.children[i]!;
      if (c.node.kind === 'field' && !this.done.has(c.node) && c.node.key.toLowerCase() === k) {
        this.done.add(c.node);
        this.ledger.mark(c.file, c.node.line, 'native');
        return c.node;
      }
    }
    return undefined;
  }

  takeAll(key: string): IniField[] {
    const k = key.toLowerCase();
    const out: IniField[] = [];
    for (const c of this.children) {
      if (c.node.kind === 'field' && !this.done.has(c.node) && c.node.key.toLowerCase() === k) {
        this.done.add(c.node);
        this.ledger.mark(c.file, c.node.line, 'native');
        out.push(c.node);
      }
    }
    return out;
  }

  blocks(type: string): BlockCursor[] {
    return this.childBlocks([type]);
  }

  childBlocks(types: readonly string[]): BlockCursor[] {
    const wanted = new Set(types.map((t) => t.toLowerCase()));
    const out: BlockCursor[] = [];
    for (const c of this.children) {
      if (c.node.kind !== 'block' || !wanted.has(c.node.type.toLowerCase())) continue;
      let cursor = this.claimed.get(c.node);
      if (!cursor) {
        cursor = new BlockCursorImpl(
          [c.node.type, ...c.node.args],
          c.node.entries.map((node) => ({ node, file: c.file })),
          this.ledger,
        );
        this.claimed.set(c.node, cursor);
        this.done.add(c.node);
      }
      out.push(cursor);
    }
    return out;
  }

  rest(domain: DomainFn): { rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] } {
    const out: { rules: UnmappedEntryV0[]; skin: UnmappedEntryV0[] } = { rules: [], skin: [] };
    for (const c of this.children) {
      if (this.done.has(c.node)) continue;
      this.done.add(c.node);
      const d = c.node.kind === 'block' ? domain(c.node.type, true) : domain(c.node.key, false);
      if (c.node.kind === 'field') {
        this.ledger.mark(c.file, c.node.line, d === 'skin' ? 'skin' : 'unmapped');
        out[d].push(fieldText(c.node));
      } else {
        forEachField(c.node, (f) => this.ledger.mark(c.file, f.line, d === 'skin' ? 'skin' : 'unmapped'));
        out[d].push(blockEntry(c.node));
      }
    }
    return out;
  }
}

/** The cursor of a module block; nothing special beyond a block cursor, named so the intent is searchable. */
class ModuleCursorImpl extends BlockCursorImpl {}

class EntryCursorImpl extends BlockCursorImpl implements EntryCursor {
  constructor(
    readonly entry: ResolvedEntry,
    ledger: PropertyLedger,
    private readonly modules: ModuleLookup | undefined,
  ) {
    super(
      [entry.kind, entry.name],
      [...entry.fields.map((s) => ({ node: s.node, file: s.file })), ...entry.blocks.map((s) => ({ node: s.node, file: s.file }))],
      ledger,
    );
  }

  moduleCursor(m: ResolvedModule): BlockCursor {
    const { node, file } = m.block;
    return new ModuleCursorImpl(
      [node.type, ...node.args],
      node.entries.map((e) => ({ node: e, file })),
      this.ledger,
    );
  }

  /**
   * The module's fields named in `takenKeys` are returned and marked native. The rest of the block goes
   * back verbatim as at most one block: marked `skin` (and always returned, header included) when the module
   * map says the module is presentation, marked `unmapped` (and returned only if something is left) otherwise.
   */
  module(m: ResolvedModule, takenKeys: readonly string[]): { taken: IniField[]; unmapped: UnmappedEntryV0[] } {
    const skin = this.modules?.(m.zh)?.domain === 'skin';
    const wanted = new Set(takenKeys.map((k) => k.toLowerCase()));
    const { node, file } = m.block;
    const taken: IniField[] = [];
    const left: UnmappedEntryV0[] = [];
    for (const e of node.entries) {
      if (e.kind === 'field' && wanted.has(e.key.toLowerCase())) {
        taken.push(e);
        this.ledger.mark(file, e.line, 'native');
        continue;
      }
      if (e.kind === 'field') {
        this.ledger.mark(file, e.line, skin ? 'skin' : 'unmapped');
        left.push(fieldText(e));
      } else {
        forEachField(e, (f) => this.ledger.mark(file, f.line, skin ? 'skin' : 'unmapped'));
        left.push(blockEntry(e));
      }
    }
    const unmapped: UnmappedEntryV0[] = skin || left.length > 0 ? [{ block: headerText(node), entries: left }] : [];
    return { taken, unmapped };
  }
}

export function createCursor(entry: ResolvedEntry, ledger: PropertyLedger, modules?: ModuleLookup): EntryCursor {
  return new EntryCursorImpl(entry, ledger, modules);
}
