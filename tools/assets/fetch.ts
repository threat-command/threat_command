// `assets:fetch`: download the 2050 release from a base URL, verify it, and unpack it into a content directory (docs/tools/assets-release.md).
//
// The checks, in order: index.json and SHA256SUMS must agree; each archive's SHA-256 must match before it is read; each archive's PROVENANCE
// lists every entry with its SHA-256 and size, and every entry must match; a blob's name must be its SHA-256. A failed check throws
// ArchiveIntegrityError and writes nothing that the game would read. Archives are applied in release order and the content index last, so
// `index.json` only appears once every blob is in place. Re-running skips archives already applied; a partial download resumes with a Range request.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { ARCHIVE_SCHEMA, LICENSE_FILE, PROVENANCE, RELEASE_INDEX, RELEASE_SCHEMA, SHA256SUMS, isHex64, sha256File } from './common';
import type { Provenance, ReleaseArchive, ReleaseIndex } from './common';
import { readTar } from './tar';
import { fetchContent } from './fetchContent';

export class ReleaseError extends Error {
  override name = 'ReleaseError';
}

/** A download, archive or entry whose bytes are not the bytes the release names. Nothing from it is applied. */
export class ArchiveIntegrityError extends Error {
  override name = 'ArchiveIntegrityError';
}

export interface FetchOptions {
  /** The directory the release is served from: `index.json`, `SHA256SUMS` and the archives. */
  base: string;
  /** The content directory to fill (the game reads `index.json` and `c/<sha256>` here). */
  dest: string;
  /** Downloads wait here as `<name>` (verified) and `<name>.part` (partial). */
  cache: string;
  /** Keep each archive in the cache after it is applied. Default false. */
  keepArchives?: boolean;
  fetch?: typeof fetch;
  log?: (line: string) => void;
}

export interface FetchResult {
  version: string;
  applied: string[];
  skipped: string[];
  blobs: number;
}

const STATE = '.assets-state.json';
const ENTRY_POLICY = /^(c\/[0-9a-f]{64}|index\.json|report\.json|LICENSE-ASSETS)$/;
const ATTEMPTS = 3;

/** The base URL as a directory URL. Only http and https are read. */
export function normalizeBase(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new ReleaseError(`the asset base is not a URL: ${raw}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ReleaseError(`the asset base must be http or https: ${raw}`);
  if (u.protocol === 'http:' && !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) throw new ReleaseError(`the asset base must be https unless it is this machine: ${raw}`);
  return u.href.endsWith('/') ? u.href : `${u.href}/`;
}

/** The release index, checked for shape: names are plain `.tar` names, hashes are SHA-256, sizes are whole bytes. */
export function parseReleaseIndex(text: string): ReleaseIndex {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ReleaseError(`${RELEASE_INDEX} is not JSON`);
  }
  const r = json as Partial<ReleaseIndex> | null;
  if (r === null || typeof r !== 'object' || r.schema !== RELEASE_SCHEMA) throw new ReleaseError(`${RELEASE_INDEX} is not a ${RELEASE_SCHEMA} index`);
  if (typeof r.game !== 'string' || typeof r.version !== 'string' || !Array.isArray(r.archives)) throw new ReleaseError(`${RELEASE_INDEX} is missing game, version or archives`);
  const seen = new Set<string>();
  for (const a of r.archives as Partial<ReleaseArchive>[]) {
    if (typeof a.name !== 'string' || !/^[A-Za-z0-9._-]+\.tar$/.test(a.name) || seen.has(a.name)) throw new ReleaseError(`bad archive name in ${RELEASE_INDEX}: ${String(a.name)}`);
    if (typeof a.sha256 !== 'string' || !isHex64(a.sha256)) throw new ReleaseError(`${a.name}: bad sha256 in ${RELEASE_INDEX}`);
    if (typeof a.bytes !== 'number' || !Number.isSafeInteger(a.bytes) || a.bytes < 0) throw new ReleaseError(`${a.name}: bad size in ${RELEASE_INDEX}`);
    seen.add(a.name);
  }
  return r as ReleaseIndex;
}

/** SHA256SUMS lines: `<sha256>  <name>`. */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const m = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
    if (m === null) throw new ReleaseError(`${SHA256SUMS}: not a checksum line: ${JSON.stringify(line)}`);
    out.set(m[2] ?? '', m[1] ?? '');
  }
  return out;
}

export async function fileSize(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

async function readState(dest: string): Promise<Record<string, string>> {
  try {
    const s = JSON.parse(await readFile(join(dest, STATE), 'utf8')) as { applied?: Record<string, string> };
    return s.applied ?? {};
  } catch {
    return {};
  }
}

async function writeState(dest: string, applied: Record<string, string>): Promise<void> {
  const tmp = join(dest, `${STATE}.part`);
  await writeFile(tmp, `${JSON.stringify({ applied }, null, 2)}\n`);
  await rename(tmp, join(dest, STATE));
}

/** Downloads `url` to `part`, resuming from what is there. Throws on HTTP errors; a body that is the wrong length is caught by the caller. */
export async function download(url: string, part: string, expectedBytes: number, f: typeof fetch, log: (l: string) => void): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    let have = await fileSize(part);
    if (have === expectedBytes && have > 0) return;
    if (have > expectedBytes) {
      await rm(part, { force: true });
      have = 0;
    }
    try {
      const res = await f(url, { cache: 'no-store', headers: have > 0 ? { Range: `bytes=${have}-` } : {} });
      if (res.status === 416 && have > 0) {
        await rm(part, { force: true });
        continue;
      }
      if (!res.ok || res.body === null) throw new ReleaseError(`${url}: HTTP ${res.status}`);
      const resumed = res.status === 206 && have > 0;
      if (have > 0 && !resumed) log(`  the server did not honour the range; starting ${url} again`);
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(part, { flags: resumed ? 'a' : 'w' }));
      return;
    } catch (e) {
      if (e instanceof ReleaseError && /HTTP 4\d\d/.test(e.message)) throw e;
      lastError = e;
      log(`  download interrupted (attempt ${attempt} of ${ATTEMPTS}): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new ReleaseError(`${url}: gave up after ${ATTEMPTS} attempts: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

/** Unpacks one verified archive into `dest`. Returns the number of blobs (c/ entries) written. */
async function unpack(archivePath: string, dest: string, rel: ReleaseArchive): Promise<number> {
  let prov: Provenance | null = null;
  const expected = new Map<string, { sha256: string; size: number }>();
  const seen = new Set<string>();
  const bad = (msg: string): ArchiveIntegrityError => new ArchiveIntegrityError(`${rel.name}: ${msg}`);
  await readTar(archivePath, async (e) => {
    if (prov === null) {
      if (e.name !== PROVENANCE) throw bad(`${PROVENANCE} must be the first entry`);
      const chunks: Buffer[] = [];
      await e.read((c) => { chunks.push(c); });
      try {
        prov = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Provenance;
      } catch {
        throw bad(`${PROVENANCE} is not JSON`);
      }
      if (prov.schema !== ARCHIVE_SCHEMA || prov.archive !== rel.name) throw bad(`${PROVENANCE} is for another archive or schema`);
      for (const en of prov.entries) {
        if (!ENTRY_POLICY.test(en.path) || expected.has(en.path)) throw bad(`${PROVENANCE} lists ${JSON.stringify(en.path)}, which is not allowed or is listed twice`);
        if (en.path.startsWith('c/') && en.path !== `c/${en.sha256}`) throw bad(`${en.path} is listed under the wrong hash`);
        expected.set(en.path, { sha256: en.sha256, size: en.size });
      }
      return;
    }
    const exp = expected.get(e.name);
    if (exp === undefined) throw bad(`${JSON.stringify(e.name)} is not in ${PROVENANCE}`);
    if (seen.has(e.name)) throw bad(`${e.name} appears twice`);
    if (e.size !== exp.size) throw bad(`${e.name} is ${e.size} bytes, ${PROVENANCE} says ${exp.size}`);
    const target = join(dest, ...e.name.split('/'));
    await mkdir(dirname(target), { recursive: true });
    const part = `${target}.part`;
    const h = createHash('sha256');
    const fh = await open(part, 'w');
    try {
      await e.read(async (c) => {
        h.update(c);
        let off = 0;
        while (off < c.length) off += (await fh.write(c, off, c.length - off)).bytesWritten;
      });
    } finally {
      await fh.close();
    }
    if (h.digest('hex') !== exp.sha256) {
      await rm(part, { force: true });
      throw bad(`${e.name} does not match its SHA-256`);
    }
    await rename(part, target);
    seen.add(e.name);
  });
  if (prov === null) throw bad(`${PROVENANCE} is missing`);
  if (seen.size !== expected.size) throw bad(`${expected.size - seen.size} listed entries are missing`);
  return [...seen].filter((n) => n.startsWith('c/')).length;
}

/** The installed content must be what the release index names: the same version, every indexed blob present at its size. */
async function verifyInstalled(dest: string, release: ReleaseIndex): Promise<number> {
  const raw = await readFile(join(dest, RELEASE_INDEX), 'utf8').catch(() => null);
  if (raw === null) throw new ReleaseError(`${dest} has no ${RELEASE_INDEX} after the fetch`);
  const v = validateContentIndex(JSON.parse(raw));
  if (!v.ok || v.value === undefined) throw new ReleaseError(`the fetched ${RELEASE_INDEX} is invalid`);
  const index: ContentIndexV0 = v.value;
  if (index.version !== release.version || index.game !== release.game) throw new ReleaseError(`the fetched ${RELEASE_INDEX} is ${index.game} ${index.version}, the release is ${release.game} ${release.version}`);
  const problems: string[] = [];
  const hashes = new Map<string, number>();
  for (const files of Object.values(index.packs)) for (const f of Object.values(files)) hashes.set(f.hash, f.size);
  for (const [hash, size] of hashes) {
    const got = await fileSize(join(dest, 'c', hash));
    if (got !== size) problems.push(`c/${hash}: ${got} bytes, the index says ${size}`);
  }
  if (problems.length > 0) throw new ReleaseError(`the content directory does not match the index:\n${problems.slice(0, 20).join('\n')}`);
  return hashes.size;
}

const CONTENT_SCHEMA = 'gen.content-index/0';

function schemaOf(text: string): unknown {
  try {
    return (JSON.parse(text) as { schema?: unknown } | null)?.schema;
  } catch {
    return undefined;
  }
}

export async function fetchAssetRelease(opts: FetchOptions): Promise<FetchResult> {
  const log = opts.log ?? (() => {});
  const f = opts.fetch ?? fetch;
  const base = normalizeBase(opts.base);
  const get = async (name: string): Promise<string> => {
    const res = await f(new URL(name, base).href, { cache: 'no-store' });
    if (!res.ok) throw new ReleaseError(`${base}${name}: HTTP ${res.status}`);
    return res.text();
  };
  const indexText = await get(RELEASE_INDEX);
  // A hosted game serves its content directory, not an archive release.
  if (schemaOf(indexText) === CONTENT_SCHEMA) return fetchContent({ base, indexText, dest: opts.dest, cache: opts.cache, fetch: f, log });
  const release = parseReleaseIndex(indexText);
  const sums = parseSums(await get(SHA256SUMS));
  for (const a of release.archives) {
    const s = sums.get(a.name);
    if (s === undefined) throw new ReleaseError(`${a.name} is not in ${SHA256SUMS}`);
    if (s !== a.sha256) throw new ReleaseError(`${a.name}: ${RELEASE_INDEX} and ${SHA256SUMS} disagree on its SHA-256`);
  }
  log(`release ${release.game} ${release.version}: ${release.archives.length} archives`);

  await mkdir(opts.dest, { recursive: true });
  await mkdir(opts.cache, { recursive: true });
  const applied = await readState(opts.dest);
  const result: FetchResult = { version: release.version, applied: [], skipped: [], blobs: 0 };

  for (const a of release.archives) {
    if (applied[a.name] === a.sha256) {
      log(`${a.name}: already applied`);
      result.skipped.push(a.name);
      continue;
    }
    const archivePath = join(opts.cache, a.name);
    const part = `${archivePath}.part`;
    let have = false;
    if ((await fileSize(archivePath)) === a.bytes) {
      const { sha256 } = await sha256File(archivePath);
      if (sha256 === a.sha256) have = true;
      else {
        log(`${a.name}: the cached copy does not match its SHA-256; downloading it again`);
        await rm(archivePath, { force: true });
      }
    }
    if (!have) {
      log(`${a.name}: downloading ${a.bytes} bytes`);
      await download(new URL(a.name, base).href, part, a.bytes, f, log);
      const got = await fileSize(part);
      if (got !== a.bytes) {
        await rm(part, { force: true });
        throw new ArchiveIntegrityError(`${a.name}: ${got} bytes arrived, the release says ${a.bytes}`);
      }
      const { sha256 } = await sha256File(part);
      if (sha256 !== a.sha256) {
        await rm(part, { force: true });
        throw new ArchiveIntegrityError(`${a.name}: SHA-256 ${sha256} does not match the release's ${a.sha256}. The download was discarded.`);
      }
      await rename(part, archivePath);
    }
    log(`${a.name}: verified, unpacking`);
    result.blobs += await unpack(archivePath, opts.dest, a);
    applied[a.name] = a.sha256;
    await writeState(opts.dest, applied);
    if (opts.keepArchives !== true) await rm(archivePath, { force: true });
    result.applied.push(a.name);
  }

  const files = await verifyInstalled(opts.dest, release);
  log(`${opts.dest}: ${files} blobs present at their indexed sizes, content ${release.version}`);
  return result;
}
