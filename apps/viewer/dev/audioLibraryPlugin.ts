// Vite DEV-ONLY plugin for the Audio Library page (apps/viewer/audio.html): the catalogue, the sound files and solar.io's review.
//
//   GET  /__audio/status               -> {"library":bool,"catalog":bool,"review":{"path","writable","error"},"requests":{"path","exists"}}
//   GET  /__audio/catalog              -> the catalogue JSON (GEN_AUDIO_CATALOG, default <repo>/content/audio-library/catalog.json)
//   GET  /__audio/catalog?fixture=1    -> the synthetic demo catalogue (apps/viewer/tests/fixtures/audio-library.json)
//   GET  /__audio/lib/<path>           -> a sound file under GEN_AUDIO_LIBRARY (default ~/threat-command-assets); Range, HEAD
//   GET  /__audio/requests             -> the sounds the audio agent asks solar.io to review (GEN_AUDIO_REQUESTS, default
//                                         <repo>/content/audio-library/review-requests.json); an empty document when the file is missing
//   GET  /__audio/requests?fixture=1   -> the synthetic requests that match the demo catalogue
//   GET  /__audio/review               -> solar.io's review document (an empty one when the file does not exist yet)
//   PUT  /__audio/review/<id>          -> merges one item's fields ({rating, favorite, category, subcategory, note}; null clears)
//   POST /__audio/review/bulk          -> {ids:[...], patch:{...}} applies one patch to many items
//
// - The library is read-only and serves audio files only (.wav .ogg .mp3 .flac .m4a .opus); paths are resolved with the data
//   plugin's `resolveInside` (no '..', no absolute paths, no encoded separators, no symlink out of the root).
// - The review file (GEN_AUDIO_REVIEW, default ~/Library/Application Support/generals-engine/audio-review.json) is never inside the
//   repo checkout or the Zero Hour install; a misplaced one turns the write endpoints off (503) instead of stopping the viewer.
// - Writes need `X-Gen-Audio-Write: 1` and an Origin naming the request's own host (CSRF); they are serialised, read the file
//   fresh, and replace it atomically (temp file + rename, the previous version kept as <file>.prev). A file that is not a review
//   document is never overwritten.
// - The requests file is read-only for the page: there is no write endpoint, the audio agent edits the file.
// - The host allowlist of the data plugin: loopback plus GEN_VIEWER_PUBLIC_HOST (the tailnet front door).
// Node-only code: nothing in the browser bundle imports this file.
import { createReadStream, existsSync, realpathSync, statSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
// Relative imports with extensions on purpose (see overlayStorePlugin.ts): Vite bundles a config's relative imports.
import { parseRange, resolveInside } from '../../../packages/client/src/dev/devDataPlugin.ts';
import { LOOPBACK_HOSTS, hostName, isInside, readBody, sameOrigin, send } from '../../../packages/client/src/dev/overlayStorePlugin.ts';
import { applyPatch, emptyReview, idProblem, parseReviewDoc, validatePatch } from '../src/audio/review.ts';
import type { ReviewDoc } from '../src/audio/review.ts';

export const AUDIO_PREFIX = '/__audio/';
export const AUDIO_WRITE_HEADER = 'x-gen-audio-write';
export const MAX_REVIEW_BODY = 1024 * 1024;
export const MAX_BULK_IDS = 10_000;
export const REQUESTS_FORMAT = 'gen.audio-review-requests/1';

export const AUDIO_TYPES: Readonly<Record<string, string>> = {
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.opus': 'audio/ogg; codecs=opus',
};

export interface AudioLibraryConfig {
  /** real path of the library root, or null when it does not exist */
  library: string | null;
  catalog: string;
  fixture: string;
  /** the review requests file (read-only) */
  requests: string;
  /** the synthetic requests that match `fixture` */
  requestsFixture: string;
  review: string;
  /** why the review file may not be written (null: it may) */
  reviewError: string | null;
  extraHosts: readonly string[];
}

const real = (p: string): string => { try { return realpathSync(p); } catch { return resolve(p); } };

/** The real path a file would have: its directory resolved through symlinks (the file itself may not exist yet). */
function realFilePath(file: string): string {
  let dir = resolve(dirname(file));
  const tail: string[] = [basename(file)];
  // walk up to the deepest existing directory so a not-yet-created Application Support folder still resolves
  while (!existsSync(dir) && dirname(dir) !== dir) { tail.unshift(basename(dir)); dir = dirname(dir); }
  return join(real(dir), ...tail);
}

export function audioLibraryConfig(env: NodeJS.ProcessEnv, repoRoot: string): AudioLibraryConfig {
  const home = env.HOME ?? homedir();
  const libRaw = env.GEN_AUDIO_LIBRARY || join(home, 'threat-command-assets');
  let library: string | null = null;
  try { if (statSync(libRaw).isDirectory()) library = realpathSync(libRaw); } catch { library = null; }
  const review = realFilePath(env.GEN_AUDIO_REVIEW || join(home, 'Library', 'Application Support', 'generals-engine', 'audio-review.json'));
  let reviewError: string | null = null;
  const repo = real(repoRoot);
  if (isInside(review, repo)) reviewError = `GEN_AUDIO_REVIEW ${review} is inside the repo checkout ${repo}; the review lives outside it`;
  for (const key of ['GEN_ZH_DATA', 'GEN_GENERALS_DATA'] as const) {
    const data = env[key];
    if (data && isInside(review, real(data))) reviewError = `GEN_AUDIO_REVIEW ${review} is inside ${key}; refusing to write into the game data`;
  }
  try { if (statSync(review).isDirectory()) reviewError = `GEN_AUDIO_REVIEW ${review} is a directory, not a file`; } catch { /* not there yet: fine */ }
  const publicHost = env.GEN_VIEWER_PUBLIC_HOST;
  return {
    library,
    catalog: resolve(env.GEN_AUDIO_CATALOG || join(repoRoot, 'content', 'audio-library', 'catalog.json')),
    fixture: join(repoRoot, 'apps', 'viewer', 'tests', 'fixtures', 'audio-library.json'),
    requests: resolve(env.GEN_AUDIO_REQUESTS || join(repoRoot, 'content', 'audio-library', 'review-requests.json')),
    requestsFixture: join(repoRoot, 'apps', 'viewer', 'tests', 'fixtures', 'audio-review-requests.json'),
    review,
    reviewError,
    extraHosts: publicHost ? [publicHost] : [],
  };
}

/** Reads the review document; a missing file is an empty document, a file that is not one is an error (never overwritten). */
export async function readReview(file: string): Promise<ReviewDoc | { error: string }> {
  let text: string;
  try { text = await readFile(file, 'utf8'); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyReview();
    throw e;
  }
  return parseReviewDoc(text);
}

let tmpCounter = 0;

/** Replaces the file atomically: a temp file in the same directory, the old version copied to <file>.prev, then a rename. */
export async function writeReviewAtomic(file: string, doc: ReviewDoc): Promise<void> {
  const dir = dirname(file);
  await mkdir(dir, { recursive: true });
  const existing = await lstat(file).catch(() => null);
  if (existing && (existing.isSymbolicLink() || !existing.isFile())) throw new Error('the review path is not a plain file');
  const tmp = join(dir, `.${basename(file)}.${process.pid}.${++tmpCounter}.tmp`);
  try {
    await writeFile(tmp, `${JSON.stringify(doc, null, 1)}\n`, { flag: 'wx' });
    if (existing) await copyFile(file, `${file}.prev`);
    await rename(tmp, file);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

const json = (res: ServerResponse, status: number, body: unknown): void => send(res, status, JSON.stringify(body), 'application/json');

/** The request handler, separate from Vite so tests mount it on a plain http server. */
export function createAudioLibraryHandler(cfg: AudioLibraryConfig) {
  const extra = new Set(cfg.extraHosts.map((h) => h.toLowerCase()));
  // one write at a time, each reading the file fresh, so two quick clicks never lose one another
  let writes: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = writes.then(fn, fn);
    writes = run.catch(() => undefined);
    return run;
  };
  const catalogCache = new Map<string, { mtime: number; raw: Buffer; gz: Buffer }>();

  async function sendCatalog(req: IncomingMessage, res: ServerResponse, file: string): Promise<void> {
    let st;
    try { st = await stat(file); } catch { return json(res, 404, { error: 'missing', path: file }); }
    let hit = catalogCache.get(file);
    if (!hit || hit.mtime !== st.mtimeMs) {
      const raw = await readFile(file);
      hit = { mtime: st.mtimeMs, raw, gz: gzipSync(raw) };
      catalogCache.set(file, hit);
    }
    const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Vary', 'Accept-Encoding');
    if (gzip) res.setHeader('Content-Encoding', 'gzip');
    const body = gzip ? hit.gz : hit.raw;
    res.setHeader('Content-Length', String(body.length));
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  /** The requests document as the audio agent wrote it (read fresh: the file is small and edited while the page is open). */
  async function sendRequests(res: ServerResponse, file: string, missingIsEmpty: boolean): Promise<void> {
    let text: string;
    try { text = await readFile(file, 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return missingIsEmpty ? json(res, 200, { format: REQUESTS_FORMAT, groups: [] }) : json(res, 404, { error: 'missing', path: file });
    }
    let doc: unknown;
    try { doc = JSON.parse(text); } catch { return send(res, 409, `${file} is not valid JSON`); }
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return send(res, 409, `${file} is not a review requests document`);
    return json(res, 200, doc);
  }

  async function sendAudio(req: IncomingMessage, res: ServerResponse, segments: string[]): Promise<void> {
    if (cfg.library === null) return send(res, 404, 'library not found');
    const last = segments[segments.length - 1] ?? '';
    let decodedLast: string;
    try { decodedLast = decodeURIComponent(last); } catch { return send(res, 400, 'bad path'); }
    const type = AUDIO_TYPES[extname(decodedLast).toLowerCase()];
    if (type === undefined) return send(res, 403, 'not an audio file');
    const file = await resolveInside(cfg.library, segments);
    if (file === null) return send(res, 403, 'forbidden path');
    let st;
    try { st = await stat(file); } catch { return send(res, 404, 'not found'); }
    if (!st.isFile()) return send(res, 403, 'not a file');
    // the real file must still be an audio file (a symlink named .wav pointing at something else inside the root is refused)
    if (AUDIO_TYPES[extname(file).toLowerCase()] === undefined) return send(res, 403, 'not an audio file');
    const range = parseRange(req.headers.range, st.size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (range === 'invalid') {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${st.size}`);
      res.end();
      return;
    }
    if (range === null) {
      res.statusCode = 200;
      res.setHeader('Content-Length', String(st.size));
      if (req.method === 'HEAD' || st.size === 0) { res.end(); return; }
      createReadStream(file).pipe(res);
      return;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${st.size}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(file, { start: range.start, end: range.end }).pipe(res);
  }

  async function write(req: IncomingMessage, res: ServerResponse, ids: string[] | null): Promise<void> {
    if (req.headers[AUDIO_WRITE_HEADER] !== '1') { req.resume(); return send(res, 403, `missing ${AUDIO_WRITE_HEADER}: 1`); }
    if (!sameOrigin(req)) { req.resume(); return send(res, 403, 'cross-origin write refused'); }
    if (cfg.reviewError !== null) { req.resume(); return send(res, 503, cfg.reviewError); }
    const body = await readBody(req, MAX_REVIEW_BODY);
    if (body === 'too-large') return send(res, 413, `larger than ${MAX_REVIEW_BODY} bytes`);
    let raw: unknown;
    try { raw = JSON.parse(body.toString('utf8')); } catch { return send(res, 400, 'not JSON'); }
    let patchRaw: unknown = raw;
    let targets: string[];
    if (ids === null) {
      const b = raw as { ids?: unknown; patch?: unknown } | null;
      if (typeof b !== 'object' || b === null || !Array.isArray(b.ids) || b.ids.length === 0) return send(res, 400, 'bulk needs {ids:[...], patch:{...}}');
      if (b.ids.length > MAX_BULK_IDS) return send(res, 413, `more than ${MAX_BULK_IDS} ids`);
      if (!b.ids.every((x): x is string => typeof x === 'string')) return send(res, 400, 'ids must be strings');
      targets = [...new Set(b.ids)];
      patchRaw = b.patch;
    } else targets = ids;
    for (const id of targets) { const p = idProblem(id); if (p !== null) return send(res, 400, `${p}: ${JSON.stringify(id.slice(0, 80))}`); }
    const v = validatePatch(patchRaw);
    if ('error' in v) return send(res, 422, v.error);
    const result = await serial(async (): Promise<{ error: string } | { entries: ReturnType<typeof applyPatch> }> => {
      const doc = await readReview(cfg.review);
      if ('error' in doc) return { error: `${doc.error} (${cfg.review}); not overwriting it` };
      const now = new Date().toISOString();
      const entries = applyPatch(doc, targets, v.patch, now);
      await writeReviewAtomic(cfg.review, doc);
      return { entries };
    });
    if ('error' in result) return send(res, 409, result.error);
    const entries = Object.fromEntries(targets.map((id) => [id, result.entries[id] ?? null]));
    return json(res, 200, { saved: targets.length, items: entries });
  }

  return async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
    const url = req.url ?? '';
    const qs = url.indexOf('?');
    const pathname = qs >= 0 ? url.slice(0, qs) : url;
    if (!pathname.startsWith(AUDIO_PREFIX)) return next();
    const query = new URLSearchParams(qs >= 0 ? url.slice(qs + 1) : '');
    try {
      const host = hostName(req.headers.host ?? '');
      if (!LOOPBACK_HOSTS.has(host) && !extra.has(host)) return send(res, 403, 'forbidden host');
      const rest = pathname.slice(AUDIO_PREFIX.length);
      const method = req.method ?? 'GET';
      const reading = method === 'GET' || method === 'HEAD';

      if (rest === 'status' && reading) {
        return json(res, 200, { library: cfg.library !== null, catalog: existsSync(cfg.catalog), review: { path: cfg.review, writable: cfg.reviewError === null, error: cfg.reviewError }, requests: { path: cfg.requests, exists: existsSync(cfg.requests) } });
      }
      if (rest === 'catalog' && reading) return sendCatalog(req, res, query.get('fixture') === '1' ? cfg.fixture : cfg.catalog);
      if (rest === 'requests' && reading) return sendRequests(res, query.get('fixture') === '1' ? cfg.requestsFixture : cfg.requests, query.get('fixture') !== '1');
      if (rest === 'requests') { req.resume(); res.setHeader('Allow', 'GET, HEAD'); return send(res, 405, 'read-only'); }
      if (rest.startsWith('lib/')) {
        if (!reading) { res.setHeader('Allow', 'GET, HEAD'); return send(res, 405, 'read-only'); }
        return sendAudio(req, res, rest.slice(4).split('/'));
      }
      if (rest === 'review' && reading) {
        const doc = await readReview(cfg.review);
        if ('error' in doc) return send(res, 409, `${doc.error} (${cfg.review})`);
        return json(res, 200, doc);
      }
      if (rest === 'review/bulk' && method === 'POST') return write(req, res, null);
      if (rest.startsWith('review/') && method === 'PUT') {
        const raw = rest.slice('review/'.length);
        let id: string;
        try { id = decodeURIComponent(raw); } catch { req.resume(); return send(res, 400, 'bad id'); }
        return write(req, res, [id]);
      }
      req.resume();
      return send(res, rest.startsWith('review') || rest === 'catalog' || rest === 'status' ? 405 : 404, 'not found');
    } catch (e) {
      if (!res.headersSent) send(res, 500, e instanceof Error ? e.message : 'error');
      else res.destroy();
    }
  };
}

/** The plugin (dev server only). It is always on: the page is part of the viewer, and the defaults are safe. */
export function audioLibraryPlugin(repoRoot: string, env: NodeJS.ProcessEnv = process.env): Plugin {
  const cfg = audioLibraryConfig(env, repoRoot);
  const handler = createAudioLibraryHandler(cfg);
  return {
    name: 'gen-audio-library',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      const log = server.config.logger;
      log.info(`[gen-audio-library] library=${cfg.library ?? '(missing)'} catalog=${cfg.catalog} review=${cfg.review} requests=${cfg.requests}`);
      if (cfg.reviewError) log.error(`[gen-audio-library] review writes are off: ${cfg.reviewError}`);
    },
  };
}
