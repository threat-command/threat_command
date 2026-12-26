// Shared shapes of the asset release: the release index (`index.json` next to the archives), the per-archive provenance, and file helpers.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';

export const RELEASE_SCHEMA = 'threat-command.assets-release/0';
export const ARCHIVE_SCHEMA = 'threat-command.assets-archive/0';
export const SHA256SUMS = 'SHA256SUMS';
export const RELEASE_INDEX = 'index.json';
export const PROVENANCE = 'PROVENANCE.json';
export const LICENSE_FILE = 'LICENSE-ASSETS';

/** What the archive's license text says when the repository has no LICENSE-ASSETS yet. The release index records which one shipped. */
export const LICENSE_PLACEHOLDER = `PLACEHOLDER: LICENSE-ASSETS is not in the repository yet.
The 2050 art and sound in this archive are licensed CC BY-NC-SA 4.0 (see docs/plans/release-prep.md section 3).
The full licence text and per-asset credits are to be added before any public release; this file must not ship as the licence.
`;

export interface ProvenanceEntry {
  path: string;
  sha256: string;
  size: number;
}

export interface Provenance {
  schema: typeof ARCHIVE_SCHEMA;
  game: string;
  version: string;
  engine: string;
  archive: string;
  role: 'pack' | 'index';
  pack: string | null;
  license: { file: string; source: 'repository' | 'placeholder' };
  entries: ProvenanceEntry[];
}

export interface ReleaseArchive {
  name: string;
  role: 'pack' | 'index';
  pack: string | null;
  bytes: number;
  sha256: string;
  files: number;
}

export interface ReleaseIndex {
  schema: typeof RELEASE_SCHEMA;
  game: string;
  version: string;
  engine: string;
  license: { file: string; source: 'repository' | 'placeholder' };
  /** pack -> the archives that hold its blobs, in order. */
  packs: Record<string, string[]>;
  /** Every archive, in the order a fetch applies them (packs first, the content index last). */
  archives: ReleaseArchive[];
}

export function sha256File(path: string): Promise<{ sha256: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256');
    let bytes = 0;
    const s = createReadStream(path, { highWaterMark: 1 << 20 });
    s.on('data', (c: string | Buffer) => {
      const b = typeof c === 'string' ? Buffer.from(c) : c;
      bytes += b.length;
      h.update(b);
    });
    s.on('error', reject);
    s.on('end', () => resolve({ sha256: h.digest('hex'), bytes }));
  });
}

export const sha256Bytes = (buf: Uint8Array): string => createHash('sha256').update(buf).digest('hex');

export async function readOptional(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

export const isHex64 = (s: string): boolean => /^[0-9a-f]{64}$/.test(s);
