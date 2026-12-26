// The known-stock table (docs/plans/two-paths.md 5.4): sizes and hashes of EA's stock archives, so the detector can tell an edited archive from a stock one.
// Hashes and sizes are facts about files, not EA content. The data is generated from a stock-verified install by `scripts/gen-known-installs.ts`
// (Steam "Ultimate Collection" 1.04, read only); other editions are added as players report them. A mismatch is a warning, never a block.
import type { BigIndex } from '@threat-command/formats';
import { KNOWN_STOCK_DATA } from './knownInstallsData';

export interface KnownArchive {
  /** size of the stock file in bytes */
  size: number;
  /** SHA-256 of the whole file (small archives only: INI, window layouts) */
  sha256?: string;
  /** SHA-256 over the BIG directory table (`key|offset|size` per entry); cheap for the large media archives */
  dirHash: string;
}

export interface KnownEdition { id: string; label: string; archives: Readonly<Record<string, KnownArchive>> }

export const KNOWN_EDITIONS: readonly KnownEdition[] = KNOWN_STOCK_DATA;

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> } } }).crypto?.subtle;
  if (subtle === undefined) throw new Error('SHA-256 needs Web Crypto (a secure context)');
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The hash of an archive's directory table (names, offsets, sizes in table order). */
export function dirHashOf(index: BigIndex): Promise<string> {
  return sha256Hex(new TextEncoder().encode(index.entries.map((e) => `${e.key}|${e.offset}|${e.size}`).join('\n')));
}

/** The logical (stock) name of an archive file: `INIZH.big.stock.bak` and `WindowZH.big.bak` are the stock `INIZH.big` and `WindowZH.big`; lowercase. */
export function logicalArchiveName(file: string): string {
  return file.toLowerCase().replace(/\.stock\.bak$/, '').replace(/\.bak$/, '');
}

/** Table key of an archive: the lowercase logical name, `base:`-prefixed for the base game's directory. */
export function knownKey(logicalName: string, dir: 'zh' | 'base'): string {
  return dir === 'base' ? `base:${logicalName.toLowerCase()}` : logicalName.toLowerCase();
}

export function findKnown(key: string): { edition: KnownEdition; archive: KnownArchive } | null {
  for (const edition of KNOWN_EDITIONS) {
    const archive = edition.archives[key];
    if (archive !== undefined) return { edition, archive };
  }
  return null;
}
