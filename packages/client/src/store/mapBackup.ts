// The map backup file (`.tcbackup`, docs/formats/map-src.md "Map backup"): every map of My maps in one file, so a player can move them to another browser or keep a copy.
// A POSIX ustar (the `.tcmap` writer and reader of `@threat-command/mapkit`), holding
//   backup.json          gen.map-backup/0: createdAt, and per map { file, id, title, logicHash }, in the library's order
//   <name>.tcmap ...     one complete `.tcmap` per map, exactly as Export writes it
//
// A backup from someone else, or a damaged one, is UNTRUSTED input. This reader bounds the whole file, the member count and each member before reading, accepts only
// `backup.json` and plain `<name>.tcmap` members (no path, no `..`), and needs the members and the manifest to agree. It never decodes a map: every member then goes
// through the ordinary `.tcmap` import (`MapLibrary.importTcmap`), so a member is checked exactly as a single shared file is. Nothing here writes anything.
//
// PRIVACY (TP-D5): no network API here, like the rest of packages/client/src/store.

import { MEMBER_NAME, TCMAP_LIMITS, TarError, readTar, writeTar } from '@threat-command/mapkit';
import type { TarLimits } from '@threat-command/mapkit';

export const BACKUP_SCHEMA = 'gen.map-backup/0';
export const BACKUP_MANIFEST = 'backup.json';
export const BACKUP_EXT = '.tcbackup';
/** At most this many maps in one backup. */
export const BACKUP_MAX_MAPS = 512;
/** The reader's bounds: 256 MB in all, the maps and the manifest, and a member no larger than a single `.tcmap` may be. */
export const BACKUP_LIMITS: TarLimits = { maxBytes: 256 * 1024 * 1024, maxEntries: BACKUP_MAX_MAPS + 1, maxMember: TCMAP_LIMITS.maxBytes };
const MANIFEST_MAX = 1024 * 1024;
const TITLE_MAX = 200;
/** A map member: a plain name ending `.tcmap`, nothing else. */
export const BACKUP_MEMBER = /^[a-z0-9][a-z0-9._-]{0,90}\.tcmap$/;

const enc = new TextEncoder();
const dec = new TextDecoder();

export class MapBackupError extends Error {
  constructor(message: string) { super(message); this.name = 'MapBackupError'; }
}

export interface MapBackupManifestV0 {
  schema: typeof BACKUP_SCHEMA;
  createdAt: string;
  maps: { file: string; id: string; title: string; logicHash: string }[];
}

/** One map going into a backup: its library entry and its `.tcmap` bytes. */
export interface BackupInput { id: string; title: string; logicHash: string; bytes: Uint8Array }

/** One map read out of a backup, not yet checked: `bytes` is an untrusted `.tcmap`. */
export interface BackupMember { file: string; title: string; bytes: Uint8Array }

const mb = (n: number): string => `${(n / 1048576).toFixed(1)} MB`;

/** The file name a backup is saved under: `threat-command-maps-YYYY-MM-DD.tcbackup`, the local date. */
export function backupFileName(at: Date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `threat-command-maps-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}${BACKUP_EXT}`;
}

/** The member name of a map: its id without `user.`, then `.tcmap`; a name that would not be a plain member, or is taken, becomes `map-<n>.tcmap`. */
function memberNames(ids: readonly string[]): string[] {
  const used = new Set<string>([BACKUP_MANIFEST]);
  return ids.map((id, i) => {
    let name = `${id.replace(/^user[.]/, '')}.tcmap`;
    if (!BACKUP_MEMBER.test(name) || name.includes('..') || used.has(name)) {
      let n = i + 1;
      do name = `map-${n++}.tcmap`; while (used.has(name));
    }
    used.add(name);
    return name;
  });
}

/** The backup's bytes. Refuses (with a sentence the player can read) a backup the reader would refuse: too many maps, or too large. */
export function writeMapBackup(maps: readonly BackupInput[], createdAt: string, limits: TarLimits = BACKUP_LIMITS): Uint8Array {
  if (maps.length === 0) throw new MapBackupError('there are no maps to back up');
  if (maps.length > limits.maxEntries - 1) throw new MapBackupError(`a backup holds at most ${limits.maxEntries - 1} maps and you have ${maps.length}; export some of them on their own`);
  const names = memberNames(maps.map((m) => m.id));
  const manifest: MapBackupManifestV0 = { schema: BACKUP_SCHEMA, createdAt, maps: maps.map((m, i) => ({ file: names[i] as string, id: m.id, title: m.title, logicHash: m.logicHash })) };
  const files: Record<string, Uint8Array> = { [BACKUP_MANIFEST]: enc.encode(`${JSON.stringify(manifest, null, 2)}\n`) };
  maps.forEach((m, i) => {
    if (m.bytes.length > limits.maxMember) throw new MapBackupError(`${m.title} is ${mb(m.bytes.length)}, larger than a map in a backup may be`);
    files[names[i] as string] = m.bytes;
  });
  const out = writeTar(files);
  if (out.length > limits.maxBytes) throw new MapBackupError(`the backup would be ${mb(out.length)}, over the ${mb(limits.maxBytes)} a backup may be; export some maps on their own`);
  return out;
}

/** Whether the bytes start like a ustar archive (cheap, before anything is read). */
function looksLikeTar(b: Uint8Array): boolean {
  return b.length >= 512 && dec.decode(b.subarray(257, 262)) === 'ustar';
}

/**
 * Reads an untrusted backup: bounds, member names, the manifest, and the members against it. Throws a `MapBackupError` with a sentence for the player when the FILE is not a
 * readable backup; a damaged MAP inside a readable backup is not this function's business (its import refuses it, and the rest go on). Returns the maps in the manifest's order.
 */
export function readMapBackup(bytes: Uint8Array, limits: TarLimits = BACKUP_LIMITS): { createdAt: string; maps: BackupMember[] } {
  if (bytes.length > limits.maxBytes) throw new MapBackupError(`the file is ${mb(bytes.length)}; a map backup is at most ${mb(limits.maxBytes)}`);
  if (!looksLikeTar(bytes)) throw new MapBackupError('this is not a map backup file');
  let members: Record<string, Uint8Array>;
  try { members = readTar(bytes, limits); } catch (e) {
    if (e instanceof TarError) throw new MapBackupError(`the backup cannot be read: ${e.message}`);
    throw e;
  }
  const names = Object.keys(members);
  if (!names.includes(BACKUP_MANIFEST) && names.includes('tcmap.json')) throw new MapBackupError('this is a single map (.tcmap), not a backup: use Import .tcmap');
  for (const n of names) {
    if (n === BACKUP_MANIFEST) continue;
    if (!MEMBER_NAME.test(n) || !BACKUP_MEMBER.test(n) || n.includes('..')) throw new MapBackupError(`the backup holds "${n}", which a map backup does not (only backup.json and .tcmap files)`);
  }
  const raw = members[BACKUP_MANIFEST];
  if (raw === undefined) throw new MapBackupError('the backup has no backup.json');
  if (raw.length > MANIFEST_MAX) throw new MapBackupError('backup.json is far larger than a backup list');
  let doc: unknown;
  try { doc = JSON.parse(dec.decode(raw)); } catch { throw new MapBackupError('backup.json is not valid JSON'); }
  const m = doc as Partial<MapBackupManifestV0> | null;
  if (m === null || typeof m !== 'object' || m.schema !== BACKUP_SCHEMA || !Array.isArray(m.maps)) throw new MapBackupError(`backup.json is not a ${BACKUP_SCHEMA} list (a newer version of the game, or not a map backup)`);
  if (m.maps.length > limits.maxEntries - 1) throw new MapBackupError(`the backup lists ${m.maps.length} maps; a backup holds at most ${limits.maxEntries - 1}`);
  const listed = new Set<string>();
  const out: BackupMember[] = [];
  for (const e of m.maps as unknown[]) {
    const r = e as { file?: unknown; title?: unknown } | null;
    if (r === null || typeof r !== 'object' || typeof r.file !== 'string' || !BACKUP_MEMBER.test(r.file) || r.file.includes('..')) throw new MapBackupError('backup.json lists a map with no plain .tcmap file name');
    if (listed.has(r.file)) throw new MapBackupError(`backup.json lists ${r.file} twice`);
    listed.add(r.file);
    const data = members[r.file];
    if (data === undefined) throw new MapBackupError(`backup.json lists ${r.file}, which the backup does not hold`);
    const title = typeof r.title === 'string' && r.title.trim() !== '' ? r.title.trim().slice(0, TITLE_MAX) : r.file.replace(/\.tcmap$/, '');
    out.push({ file: r.file, title, bytes: data });
  }
  for (const n of names) if (n !== BACKUP_MANIFEST && !listed.has(n)) throw new MapBackupError(`the backup holds ${n}, which backup.json does not list`);
  return { createdAt: typeof m.createdAt === 'string' ? m.createdAt : '', maps: out };
}
