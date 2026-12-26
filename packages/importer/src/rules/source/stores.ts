// The stores other than objects (plan section 3.3): a block becomes one entry; its top-level fields merge by
// the key rules; nested blocks are kept in order. What differs per store is how a default template is
// copied in and what a second definition of the same name does.
import type { IniBlock, IniField } from '@threat-command/formats';
import type { EntryKind, ResolvedEntry, Sourced } from '../contracts';
import type { DiagnosticSink, SupersededSet } from './collector';
import { mergeField } from './mergeRules';

/** Top-level block type (lowercase) of each store. */
export const STORE_OF_BLOCK: Readonly<Record<string, EntryKind>> = {
  science: 'science',
  playertemplate: 'faction',
  weapon: 'weapon',
  objectcreationlist: 'objectCreationList',
  locomotor: 'locomotor',
  specialpower: 'specialPower',
  armor: 'armor',
  upgrade: 'upgrade',
  commandset: 'commandSet',
  commandbutton: 'command',
  gamedata: 'gameData',
  cratedata: 'crateData',
};

/** Stores whose new entries start as a copy of a named default entry (which is not itself an entry). */
const DEFAULT_NAME: Partial<Record<EntryKind, string>> = { upgrade: 'DefaultUpgrade', specialPower: 'DefaultSpecialPower' };

/**
 * What a second definition of the same name does:
 *   overlay  the new lines are parsed onto the existing entry (Upgrade, Science, SpecialPower);
 *   reparse  the old content is cleared and the new block parsed (Armor, ObjectCreationList);
 *   replace  the later definition replaces the earlier one and the game would complain (everything else).
 */
type Redefinition = 'overlay' | 'reparse' | 'replace';
const REDEFINITION: { readonly [K in EntryKind]: Redefinition } = {
  object: 'replace', weapon: 'replace', armor: 'reparse', locomotor: 'replace', upgrade: 'overlay', science: 'overlay',
  specialPower: 'overlay', commandSet: 'replace', command: 'replace', objectCreationList: 'reparse', faction: 'replace', gameData: 'overlay', crateData: 'replace',
};

/** The veterancy upgrades UpgradeCenter::init creates in code; data refers to them by these names. */
export const BUILTIN_UPGRADES = ['Upgrade_Veterancy_VETERAN', 'Upgrade_Veterancy_ELITE', 'Upgrade_Veterancy_HEROIC'] as const;
export const BUILTIN_FILE = '(builtin)';

/** GameData and AIData are singletons; their one entry is named like the block. */
export const GAME_DATA_NAME = 'GameData';

interface Stored {
  entry: { -readonly [K in keyof ResolvedEntry]: ResolvedEntry[K] };
  fields: Sourced<IniField>[];
  blocks: Sourced<IniBlock>[];
}

export class SimpleStores {
  private readonly stored = new Map<string, Stored>();

  constructor(
    private readonly sink: DiagnosticSink,
    private readonly superseded: SupersededSet,
  ) {
    for (const name of BUILTIN_UPGRADES) this.stored.set(this.id('upgrade', name), this.fresh('upgrade', name, { file: BUILTIN_FILE, line: 0, endLine: 0 }, 'builtin', true));
  }

  private id = (kind: EntryKind, name: string): string => `${kind}:${name}`;

  private fresh(kind: EntryKind, name: string, source: ResolvedEntry['source'], copiedFrom: string | null, builtin: boolean): Stored {
    const fields: Sourced<IniField>[] = [];
    const blocks: Sourced<IniBlock>[] = [];
    return {
      fields,
      blocks,
      entry: { kind, name, source, copiedFrom, redefinedAt: [], builtin, fields, blocks, modules: [] },
    };
  }

  define(kind: EntryKind, name: string, block: IniBlock, file: string): void {
    const key = this.id(kind, name);
    const existing = this.stored.get(key);
    let target: Stored;

    if (existing) {
      const how = REDEFINITION[kind];
      existing.entry.redefinedAt.push({ file, line: block.line });
      if (how === 'overlay') {
        existing.entry.builtin = false;
        target = existing;
      } else {
        if (how === 'replace') {
          this.sink.warning('duplicate-definition', `${kind} ${name} is defined again (first at ${existing.entry.source.file}:${existing.entry.source.line}); the later definition replaces it`, file, block.line);
        } else {
          this.sink.info('redefined', `${kind} ${name} is defined again (first at ${existing.entry.source.file}:${existing.entry.source.line}); the game clears the old content and parses the new one`, file, block.line);
        }
        for (const f of existing.fields) this.superseded.sourcedField(f, kind);
        for (const b of existing.blocks) this.superseded.sourcedBlock(b, kind);
        existing.fields.length = 0;
        existing.blocks.length = 0;
        this.copyDefault(kind, existing);
        target = existing;
      }
    } else {
      target = this.fresh(kind, name, { file, line: block.line, endLine: block.endLine }, null, false);
      this.copyDefault(kind, target);
      this.stored.set(key, target);
    }

    for (const e of block.entries) {
      if (e.kind === 'field') {
        mergeField(kind, target.fields, { node: e, file }, (dropped) => this.superseded.sourcedField(dropped, kind));
      } else {
        target.blocks.push({ node: e, file });
      }
    }
  }

  /**
   * `AIData` (Default/AIData.ini, then AIData.ini): a nested block of the one `zh.GameData` entry. Each block is kept as
   * written (the mapper reads them in load order, the last one wins a key), so every line keeps its own file and number.
   */
  defineAiData(block: IniBlock, file: string): void {
    const target = this.gameDataEntry(file, block.line, block.endLine);
    target.blocks.push({ node: block, file });
  }

  /**
   * `Rank N` (Rank.ini): like AIData, a nested block of the one `zh.GameData` entry; the mapper turns the blocks into
   * `ranks[]` (decision M5-D4). EA's RankInfoStore appends one rank per block in file order.
   */
  defineRank(block: IniBlock, file: string): void {
    const target = this.gameDataEntry(file, block.line, block.endLine);
    target.blocks.push({ node: block, file });
  }

  private gameDataEntry(file: string, line: number, endLine: number): Stored {
    const key = this.id('gameData', GAME_DATA_NAME);
    let target = this.stored.get(key);
    if (!target) {
      target = this.fresh('gameData', GAME_DATA_NAME, { file, line, endLine }, null, false);
      this.stored.set(key, target);
    }
    return target;
  }

  /** A new entry of a store with a default template starts as a copy of it. */
  private copyDefault(kind: EntryKind, into: Stored): void {
    const defaultName = DEFAULT_NAME[kind];
    if (defaultName === undefined || into.entry.name === defaultName) return;
    const def = this.stored.get(this.id(kind, defaultName));
    if (!def) return;
    into.fields.push(...def.fields);
    into.blocks.push(...def.blocks);
    into.entry.copiedFrom = into.entry.builtin ? 'builtin' : defaultName;
  }

  /** Every entry except the default templates, in definition order (built-ins first). */
  entries(): ResolvedEntry[] {
    return [...this.stored.values()]
      .filter((s) => s.entry.name !== DEFAULT_NAME[s.entry.kind])
      .map((s) => s.entry);
  }
}
