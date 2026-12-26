// Vite DEV-ONLY plugin: the opt-in tuning overlay store (Milestone 7 WP-B, plan 9.4, decision M7-D7). The data plugin
// (`devDataPlugin.ts`) stays read-only; this is the only write path, and every guard is explicit:
//
//   GET /__gen/overlays/status      -> {"overlays":true,"mods":true}
//   GET /__gen/overlays/            -> JSON list [{id, name, size, modified}] of the <id>.json files
//   GET /__gen/overlays/<id>.json   -> the file
//   PUT /__gen/overlays/<id>.json   -> writes it (atomic: temp file + rename; the previous version kept as <id>.json.prev)
//
// - Enabled only for `vite serve` and only when GEN_OVERLAY_DIR names an existing directory (scripts/game-service.sh sets
//   `~/Library/Application Support/generals-engine/overlays`, decision M7-S3: outside the repo, MEGA and the install).
// - Refuses to start when the directory's real path is inside GEN_ZH_DATA (or GEN_GENERALS_DATA), contains it, or is inside the repo.
// - Names are `^[a-z0-9][a-z0-9-]{0,63}\.json$`, resolved with `resolveInside` (no subdirectories, no symlink out of the directory).
// - PUT needs `X-Gen-Overlay-Write: 1` and an Origin naming the request's own host (CSRF), a body of at most 256 KB that is an overlay
//   whose `id` is the file name, and passes `validateOverlay`. No DELETE: reverting happens in the game; old presets stay on disk.
// - The host allowlist of the data plugin: loopback plus GEN_GAME_PUBLIC_HOST (the tailnet front door).
//
// The mod app's per-game state lives beside the presets (plan docs/plans/mod-app.md 3.5, docs/formats/modstate.md):
//
//   GET /__gen/mods/<game>.json     -> the stored `gen.modstate/0` document (404 when none)
//   PUT /__gen/mods/<game>.json     -> writes it to GEN_OVERLAY_DIR/mods/<game>.json (atomic, previous kept as <game>.json.prev)
//
// Same guards as above (host, `X-Gen-Overlay-Write`, same-host Origin), and: a name `^[a-z0-9][a-z0-9-]{0,31}\.json$` (anything else, `../` included, is 400), a body of at
// most 1 MB that is a valid `gen.modstate/0` for that game with every profile through `validateOverlay` (400 with the issues otherwise), and optimistic concurrency:
// `If-Match: <rev>` must equal the stored document's `rev` (0 when no file) and the body's `rev` must be that plus one; a stale `If-Match` is 409 with the stored
// document as the body. `GET /__gen/overlays/status` reports `{"overlays":true,"mods":true}`.
// Node-only code: nothing in the browser bundle imports this file.

import { copyFile, lstat, mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { statSync, realpathSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
// Relative imports on purpose: Vite bundles a config's relative imports (TypeScript compiled), while a bare `@threat-command/packs` import would be handed to
// Node's type stripping, which refuses TypeScript-only syntax elsewhere in that package and stops the dev server from starting.
import { OVERLAY_ID_PATTERN, OVERLAY_SCHEMA } from '../../../packs/src/overlay.ts';
import type { OverlayIssue } from '../../../packs/src/overlay.ts';
import { validateOverlay } from '../../../packs/src/validateOverlay.ts';
import { describeModStateIssues, validateModState } from '../mods/modState.ts';
import type { ModState } from '../mods/modState.ts';
import { resolveInside } from './devDataPlugin.ts';

export const OVERLAYS_PREFIX = '/__gen/overlays/';
export const MODS_PREFIX = '/__gen/mods/';
export const WRITE_HEADER = 'x-gen-overlay-write';
export const MAX_BODY_BYTES = 256 * 1024;
/** A mod state holds profiles, history and undo versions; the cap is the plan's 1 MB. */
export const MAX_MODS_BODY_BYTES = 1024 * 1024;
const NAME = /^[a-z0-9][a-z0-9-]{0,63}\.json$/;
const MODS_NAME = /^[a-z0-9][a-z0-9-]{0,31}\.json$/;

/** True when `inner` is `outer` or below it (both real paths). */
export const isInside = (inner: string, outer: string): boolean => inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);

export interface OverlayStoreConfig {
  /** Real path of the overlays directory. */
  dir: string;
  extraHosts: readonly string[];
}

/**
 * The store's configuration from the environment, or null when it is off (GEN_OVERLAY_DIR unset, or not an existing directory). Throws, so the
 * dev server does not start, when the directory overlaps the Zero Hour data (either direction) or lies inside the repo checkout.
 */
export function overlayStoreConfig(env: NodeJS.ProcessEnv, repoRoot: string): OverlayStoreConfig | null {
  const raw = env.GEN_OVERLAY_DIR;
  if (!raw) return null;
  let dir: string;
  try {
    if (!statSync(raw).isDirectory()) return null;
    dir = realpathSync(raw);
  } catch {
    return null;
  }
  const real = (p: string): string => { try { return realpathSync(p); } catch { return resolve(p); } };
  for (const key of ['GEN_ZH_DATA', 'GEN_GENERALS_DATA'] as const) {
    const data = env[key];
    if (!data) continue;
    const d = real(data);
    if (isInside(dir, d)) throw new Error(`overlay store: GEN_OVERLAY_DIR ${dir} is inside ${key} ${d}; refusing to write into the game data`);
    if (isInside(d, dir)) throw new Error(`overlay store: GEN_OVERLAY_DIR ${dir} contains ${key} ${d}; refusing to start`);
  }
  const repo = real(repoRoot);
  if (isInside(dir, repo)) throw new Error(`overlay store: GEN_OVERLAY_DIR ${dir} is inside the repo checkout ${repo}; presets live outside it (decision M7-S3)`);
  const extra = env.GEN_GAME_PUBLIC_HOST;
  return { dir, extraHosts: extra ? [extra] : [] };
}

export function send(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}

export const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
export const hostName = (hostHeader: string): string => hostHeader.replace(/:\d+$/, '').toLowerCase();

/** The PUT's Origin names the host the request was sent to, so a page on another site cannot write (CSRF). */
export function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || origin === '' || origin === 'null') return false;
  try { return new URL(origin).hostname.toLowerCase() === hostName(req.headers.host ?? ''); } catch { return false; }
}

export function readBody(req: IncomingMessage, limit: number): Promise<Buffer | 'too-large'> {
  return new Promise((resolveBody, reject) => {
    const declared = Number(req.headers['content-length'] ?? '0');
    if (declared > limit) { req.resume(); resolveBody('too-large'); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) { over = true; return; }
      if (!over) chunks.push(c);
    });
    req.on('end', () => resolveBody(over ? 'too-large' : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** Why a PUT body is refused (null: it is a valid overlay named for its file): the structural minimum, then `validateOverlay`. */
function documentProblems(doc: unknown, id: string, validate: (d: unknown) => OverlayIssue[]): string | null {
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return 'not an overlay document';
  const d = doc as { schema?: unknown; id?: unknown; label?: unknown; patches?: unknown; targets?: unknown };
  if (d.schema !== OVERLAY_SCHEMA) return `schema is not ${OVERLAY_SCHEMA}`;
  if (typeof d.id !== 'string' || !OVERLAY_ID_PATTERN.test(d.id)) return 'bad id';
  if (d.id !== id) return `the document id "${d.id}" is not the file name "${id}.json"`;
  if (typeof d.label !== 'string' || d.label === '' || !Array.isArray(d.patches) || typeof d.targets !== 'object' || d.targets === null) return 'not an overlay document';
  const issues: OverlayIssue[] = validate(doc);
  const errors = issues.filter((i) => i.severity === 'error');
  return errors.length === 0 ? null : errors.map((i) => `${i.code}${i.at ? ` at ${i.at}` : ''}: ${i.message}`).join('; ');
}

let tmpCounter = 0;

/** The revision of a stored state text (0 when it is missing or not a readable state: the old file is kept as `.prev` either way). */
function storedRev(text: Buffer | null): number {
  if (text === null) return 0;
  try { const rev = (JSON.parse(text.toString('utf8')) as { rev?: unknown }).rev; return typeof rev === 'number' && Number.isInteger(rev) && rev >= 0 ? rev : 0; } catch { return 0; }
}

/** The request handler, separate from Vite so tests mount it on a plain http server. */
export function createOverlayStoreHandler(cfg: OverlayStoreConfig, validate: (d: unknown) => OverlayIssue[] = validateOverlay) {
  const extra = new Set(cfg.extraHosts.map((h) => h.toLowerCase()));
  const modsDir = join(cfg.dir, 'mods');
  // one write at a time per game, so two PUTs cannot both pass the revision check
  const locks = new Map<string, Promise<unknown>>();
  const exclusive = <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const run = (locks.get(key) ?? Promise.resolve()).then(job, job);
    locks.set(key, run.catch(() => undefined));
    return run;
  };

  async function handleMods(req: IncomingMessage, res: ServerResponse, rest: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'PUT') {
      res.setHeader('Allow', 'GET, HEAD, PUT');
      return send(res, 405, 'GET, HEAD and PUT only');
    }
    let name: string;
    try { name = decodeURIComponent(rest); } catch { return send(res, 400, 'bad name'); }
    if (rest.includes('/') || !MODS_NAME.test(name)) return send(res, 400, 'the name is <game>.json: lowercase letters, digits and hyphens');
    const game = name.slice(0, -5);
    const file = join(modsDir, name);

    if (req.method === 'GET' || req.method === 'HEAD') {
      const real = await resolveInside(modsDir, [rest]).catch(() => null);
      if (real === null || real !== file) return send(res, 404, 'not found');
      let text: Buffer;
      try { text = await readFile(file); } catch { return send(res, 404, 'not found'); }
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Length', String(text.length));
      res.end(req.method === 'HEAD' ? undefined : text);
      return;
    }

    // PUT
    if (req.headers[WRITE_HEADER] !== '1') { req.resume(); return send(res, 403, `missing ${WRITE_HEADER}: 1`); }
    if (!sameOrigin(req)) { req.resume(); return send(res, 403, 'cross-origin write refused'); }
    const ifMatchRaw = req.headers['if-match'];
    if (typeof ifMatchRaw !== 'string' || !/^\d{1,9}$/.test(ifMatchRaw)) { req.resume(); return send(res, 400, 'If-Match must be the revision you loaded (0 when nothing is saved yet)'); }
    const ifMatch = Number(ifMatchRaw);
    const body = await readBody(req, MAX_MODS_BODY_BYTES);
    if (body === 'too-large') return send(res, 413, `larger than ${MAX_MODS_BODY_BYTES} bytes`);
    let doc: unknown;
    try { doc = JSON.parse(body.toString('utf8')); } catch { return send(res, 400, 'not JSON'); }
    const issues = validateModState(doc, validate);
    if (issues.length > 0) return send(res, 400, describeModStateIssues(issues));
    const state = doc as ModState;
    if (state.game !== game) return send(res, 400, `the document is for game "${state.game}", the file is ${name}`);
    if (state.rev !== ifMatch + 1) return send(res, 400, `rev must be If-Match + 1 (${ifMatch + 1}), not ${state.rev}`);

    return exclusive(game, async () => {
      await mkdir(modsDir, { recursive: true });
      const real = await resolveInside(modsDir, [rest]);
      if (real === null || real !== file) return send(res, 403, 'forbidden path');
      const existing = await lstat(file).catch(() => null);
      if (existing?.isSymbolicLink() || (existing && !existing.isFile())) return send(res, 403, 'not a plain file');
      const current = existing ? await readFile(file).catch(() => null) : null;
      if (storedRev(current) !== ifMatch) {
        res.statusCode = 409;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(current ?? '');
        return;
      }
      const tmp = join(modsDir, `.${name}.${process.pid}.${++tmpCounter}.tmp`);
      try {
        await writeFile(tmp, body, { flag: 'wx' });
        if (existing) await copyFile(file, `${file}.prev`);
        await rename(tmp, file);
      } catch (e) {
        await unlink(tmp).catch(() => undefined);
        throw e;
      }
      return send(res, 200, JSON.stringify({ saved: name, rev: state.rev }), 'application/json');
    });
  }

  return async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
    const url = req.url ?? '';
    const qs = url.indexOf('?');
    const pathname = qs >= 0 ? url.slice(0, qs) : url;
    const isMods = pathname.startsWith(MODS_PREFIX);
    if (!isMods && !pathname.startsWith(OVERLAYS_PREFIX)) return next();
    try {
      const host = hostName(req.headers.host ?? '');
      if (!LOOPBACK_HOSTS.has(host) && !extra.has(host)) return send(res, 403, 'forbidden host');
      if (isMods) return await handleMods(req, res, pathname.slice(MODS_PREFIX.length));
      const rest = pathname.slice(OVERLAYS_PREFIX.length);
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'PUT') {
        res.setHeader('Allow', 'GET, HEAD, PUT');
        return send(res, 405, 'GET, HEAD and PUT only');
      }
      if (rest === 'status') {
        if (req.method === 'PUT') return send(res, 405, 'read-only');
        return send(res, 200, JSON.stringify({ overlays: true, mods: true }), 'application/json');
      }
      if (rest === '') {
        if (req.method === 'PUT') return send(res, 405, 'not a file');
        const names = (await readdir(cfg.dir, { withFileTypes: true })).filter((d) => d.isFile() && NAME.test(d.name)).map((d) => d.name).sort();
        const list = (await Promise.all(names.map(async (name) => {
          const s = await stat(join(cfg.dir, name)).catch(() => null);
          return s ? { id: name.slice(0, -5), name, size: s.size, modified: s.mtime.toISOString() } : null;
        }))).filter((x) => x !== null);
        return send(res, 200, JSON.stringify(list), 'application/json');
      }
      // exactly one segment, `<id>.json` (checked on the raw text and on the decoded one)
      let name: string;
      try { name = decodeURIComponent(rest); } catch { return send(res, 400, 'bad name'); }
      if (rest.includes('/') || !NAME.test(name)) return send(res, 403, 'forbidden path');
      const file = await resolveInside(cfg.dir, [rest]);
      if (file === null || file !== join(cfg.dir, name)) return send(res, 403, 'forbidden path');

      if (req.method === 'GET' || req.method === 'HEAD') {
        let text: Buffer;
        try { text = await readFile(file); } catch { return send(res, 404, 'not found'); }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Length', String(text.length));
        res.end(req.method === 'HEAD' ? undefined : text);
        return;
      }

      // PUT
      if (req.headers[WRITE_HEADER] !== '1') { req.resume(); return send(res, 403, `missing ${WRITE_HEADER}: 1`); }
      if (!sameOrigin(req)) { req.resume(); return send(res, 403, 'cross-origin write refused'); }
      const body = await readBody(req, MAX_BODY_BYTES);
      if (body === 'too-large') return send(res, 413, `larger than ${MAX_BODY_BYTES} bytes`);
      let doc: unknown;
      try { doc = JSON.parse(body.toString('utf8')); } catch { return send(res, 400, 'not JSON'); }
      const problem = documentProblems(doc, name.slice(0, -5), validate);
      if (problem !== null) return send(res, 422, problem);
      // never write through a symlink sitting at the name (resolveInside already refused one leading outside)
      const existing = await lstat(file).catch(() => null);
      if (existing?.isSymbolicLink() || (existing && !existing.isFile())) return send(res, 403, 'not a plain file');
      const tmp = join(cfg.dir, `.${name}.${process.pid}.${++tmpCounter}.tmp`);
      try {
        await writeFile(tmp, body, { flag: 'wx' });
        if (existing) await copyFile(file, `${file}.prev`);
        await rename(tmp, file);
      } catch (e) {
        await unlink(tmp).catch(() => undefined);
        throw e;
      }
      return send(res, 200, JSON.stringify({ saved: name }), 'application/json');
    } catch (e) {
      if (!res.headersSent) send(res, 500, e instanceof Error ? e.message : 'error');
      else res.destroy();
    }
  };
}

/** Returns the plugin, or null when GEN_OVERLAY_DIR is unset or not a directory (throws when it is unsafe, see `overlayStoreConfig`). */
export function overlayStorePlugin(repoRoot: string, env: NodeJS.ProcessEnv = process.env): Plugin | null {
  const cfg = overlayStoreConfig(env, repoRoot);
  if (cfg === null) return null;
  const handler = createOverlayStoreHandler(cfg);
  return {
    name: 'gen-overlay-store',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      server.config.logger.info(`[gen-overlay-store] tuning presets read and written in ${cfg.dir}`);
    },
    // `vite preview` (the production build the game service can serve) gets the same endpoint; it is middleware, never part of the bundle
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => { void handler(req, res, next); });
      server.config.logger.info(`[gen-overlay-store] tuning presets read and written in ${cfg.dir}`);
    },
  };
}
