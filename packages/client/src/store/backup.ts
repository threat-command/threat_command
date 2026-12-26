// The backup file (docs/plans/two-paths.md 4.2): the whole converted install in ONE file the player saves wherever they like. It loads on any browser or profile in seconds, as a
// sequential copy with no conversion and no install needed. It holds converted EA content, so it is a personal copy: it is written only by the player's own save action and never uploaded.
//
// Format `TCBK1`: the 6 bytes "TCBK1\n", a u32 little-endian header length, the header (UTF-8 JSON), then the bodies of the files in header order. Uncompressed: the converted textures
// and audio are already compressed formats, and a plain layout keeps the copy sequential and the export free of any memory copy (the parts are the stores' own File objects).
import { INSTALL_FILE, PROGRESS_FILE, parseInstallManifest } from './installManifest';
import type { InstallManifestV0 } from './installManifest';
import { walk } from './contentStore';
import type { ContentStore } from './contentStore';

const MAGIC = new TextEncoder().encode('TCBK1\n');
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface BackupHeader {
  schema: 'gen.backup/0';
  game: string;
  installId: string;
  importerVersion: string;
  createdAt: string;
  files: { path: string; size: number }[];
}

export class BackupError extends Error {
  constructor(message: string) { super(message); this.name = 'BackupError'; }
}

/** The backup as a Blob: the header, then each file of the install as the store's own blob (no copy). `root` is the install folder with a trailing '/'. */
export async function exportBackup(store: ContentStore, root: string, manifest: InstallManifestV0, now: () => string = () => new Date().toISOString()): Promise<Blob> {
  const rels = (await walk(store, root.replace(/\/$/, ''))).filter((p) => p !== PROGRESS_FILE);
  const parts: BlobPart[] = [];
  const files: BackupHeader['files'] = [];
  // install.json first, so a reader can look at it without the rest
  const ordered = [INSTALL_FILE, ...rels.filter((p) => p !== INSTALL_FILE)];
  for (const rel of ordered) {
    const blob = await store.blob(`${root}${rel}`);
    if (blob === null) throw new BackupError(`${rel} is missing from the install, so it cannot be saved`);
    files.push({ path: rel, size: blob.size });
    parts.push(blob);
  }
  const header: BackupHeader = { schema: 'gen.backup/0', game: manifest.game, installId: manifest.installId, importerVersion: manifest.importerVersion, createdAt: now(), files };
  const head = enc.encode(JSON.stringify(header));
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, head.length, true);
  return new Blob([MAGIC as BlobPart, len as BlobPart, head as BlobPart, ...parts]);
}

export async function readBackupHeader(file: Blob): Promise<{ header: BackupHeader; bodyStart: number }> {
  const fixed = new Uint8Array(await file.slice(0, MAGIC.length + 4).arrayBuffer());
  if (fixed.length < MAGIC.length + 4 || !MAGIC.every((b, i) => fixed[i] === b)) throw new BackupError('This is not a Threat Command backup file.');
  const headLen = new DataView(fixed.buffer).getUint32(MAGIC.length, true);
  if (headLen > 64 * 1024 * 1024 || MAGIC.length + 4 + headLen > file.size) throw new BackupError('This backup file is cut short or damaged.');
  let header: BackupHeader;
  try { header = JSON.parse(dec.decode(new Uint8Array(await file.slice(MAGIC.length + 4, MAGIC.length + 4 + headLen).arrayBuffer()))) as BackupHeader; } catch { throw new BackupError('This backup file is damaged (its header does not read).'); }
  if (header.schema !== 'gen.backup/0' || !Array.isArray(header.files)) throw new BackupError('This backup file is from a version this game does not know.');
  const bodyStart = MAGIC.length + 4 + headLen;
  const total = header.files.reduce((n, f) => n + f.size, 0);
  if (bodyStart + total !== file.size) throw new BackupError('This backup file is cut short or damaged (its size does not match its contents).');
  return { header, bodyStart };
}

/**
 * Copies a backup into a store under `<game>/<installId>/`, sequentially, with no conversion. The new install is written under its own id and only counts once install.json is
 * there; the caller then points the library at it. Returns the manifest it carried.
 */
export async function importBackup(file: Blob, store: ContentStore, progress: (done: number, total: number) => void = () => undefined): Promise<{ root: string; manifest: InstallManifestV0 }> {
  const { header, bodyStart } = await readBackupHeader(file);
  if (header.files[0]?.path !== INSTALL_FILE) throw new BackupError('This backup file is damaged (it has no install.json first).');
  for (const f of header.files) if (f.path.startsWith('/') || f.path.split('/').some((s) => s === '' || s === '.' || s === '..')) throw new BackupError(`This backup file names an unsafe path: ${f.path}`);
  let at = bodyStart;
  const bodies = header.files.map((f) => { const start = at; at += f.size; return start; });
  const root = `${header.game}/${header.installId}/`;
  // install.json is written LAST: a copy that stops half-way is an unfinished install, never a complete-looking one
  const manifestBytes = new Uint8Array(await file.slice(bodies[0] as number, (bodies[0] as number) + (header.files[0] as { size: number }).size).arrayBuffer());
  const manifest = parseInstallManifest(manifestBytes);
  const total = header.files.length;
  for (let i = 1; i < header.files.length; i++) {
    const f = header.files[i] as { path: string; size: number };
    await store.write(`${root}${f.path}`, new Uint8Array(await file.slice(bodies[i] as number, (bodies[i] as number) + f.size).arrayBuffer()));
    if (i % 50 === 0) progress(i, total);
  }
  await store.write(`${root}${INSTALL_FILE}`, manifestBytes);
  progress(total, total);
  return { root, manifest };
}
