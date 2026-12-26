// The install fingerprint and the cache namespace (decision "Load cache"): what must be equal for a cached conversion to be the one a
// fresh import would make. Pure and cheap: it lists two directories and hashes the answer; it opens no archive.
import { IMPORTER_VERSION, planLoadOrder } from '@threat-command/importer';
import type { DataDirectory, ImportProfile } from '@threat-command/importer';

/** Bump when the layout or meaning of cached entries changes (cachedBackend.ts, cachedRules.ts). */
export const CACHE_FORMAT = 1;

/** Loose install files the importer reads besides the archives (`GameData.readLoose`): their directories are part of the fingerprint. */
const LOOSE_DIRS: readonly (readonly string[])[] = [['Data', 'Scripts']];

type Entry = { name: string; kind: 'file' | 'directory'; size?: number; mtime?: number };

async function listOf(dir: DataDirectory | null): Promise<readonly Entry[]> {
  return dir === null ? [] : dir.list();
}

async function looseListing(root: DataDirectory | null, path: readonly string[]): Promise<readonly Entry[]> {
  let dir = root;
  for (const part of path) {
    if (dir === null) return [];
    const entries = await dir.list();
    const hit = entries.find((e) => e.kind === 'directory' && e.name.toLowerCase() === part.toLowerCase());
    if (hit === undefined) return [];
    dir = await dir.openDirectory(hit.name);
  }
  return listOf(dir);
}

const line = (tag: string, e: Entry): string => `${tag}|${e.name}|${e.size ?? '?'}|${e.mtime ?? '?'}`;

/** The text that is hashed: the planned archives with their sizes and modification times, and the loose directories the importer reads. */
export async function fingerprintText(zh: DataDirectory, base: DataDirectory | null, profile: ImportProfile): Promise<string> {
  const zhEntries = (await listOf(zh)).filter((e) => e.kind === 'file');
  const baseEntries = (await listOf(base)).filter((e) => e.kind === 'file');
  const plan = planLoadOrder(zhEntries.map((e) => e.name), baseEntries.map((e) => e.name), { profile });
  const lines: string[] = [`profile|${profile}`];
  for (const a of plan.archives) {
    const entry = (a.dir === 'zh' ? zhEntries : baseEntries).find((e) => e.name === a.file);
    lines.push(entry === undefined ? `archive|${a.dir}|${a.file}|missing` : line(`archive|${a.dir}`, entry));
  }
  for (const [tag, root] of [['zh', zh], ['base', base]] as const) {
    for (const path of LOOSE_DIRS) {
      const files = (await looseListing(root, path)).filter((e) => e.kind === 'file');
      for (const e of files) lines.push(line(`loose|${tag}|${path.join('/')}`, e));
    }
  }
  return lines.join('\n');
}

/** SHA-256 in hex where Web Crypto exists (secure contexts); a two-lane 32-bit hash otherwise (this is cache keying, not security). */
export async function hashText(text: string): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  const bytes = new TextEncoder().encode(text);
  if (subtle !== undefined) {
    const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const b of bytes) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + b, 0x85ebca6b) >>> 0;
    h2 ^= h2 >>> 13;
  }
  return `x${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export async function installFingerprint(zh: DataDirectory, base: DataDirectory | null, profile: ImportProfile): Promise<string> {
  return hashText(await fingerprintText(zh, base, profile));
}

/** What the page tells a worker about the build it belongs to; `version` changes whenever the importer, formats or packs source does. */
export interface CacheRequest { version: string }

/**
 * Every key of one install under one importer build starts with this namespace. Anything that changes the cached data changes it:
 * the cache layout (`CACHE_FORMAT`), the source of the importer and what it reads (`request.version`), the importer's own version string,
 * the profile and the install fingerprint.
 */
export async function cacheNamespace(request: CacheRequest, zh: DataDirectory, base: DataDirectory | null, profile: ImportProfile): Promise<string> {
  const fp = await installFingerprint(zh, base, profile);
  return `gen${CACHE_FORMAT}|${request.version}|${IMPORTER_VERSION}|${profile}|${fp}/`;
}
