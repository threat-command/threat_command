// Vite dev/preview plugin: the issue reporter's report store (docs/formats/report.md), modelled on the tuning overlay store (overlayStorePlugin.ts):
//
//   GET  /__gen/reports/status  -> {"reports":true}
//   POST /__gen/reports/        -> body: the report as a stored zip (the page's wire format; nothing is ever downloaded);
//                                  writes <GEN_REPORT_DIR>/<YYYYMMDD-HHMMSS>-<slug>/ and answers {"id","dir"}
//
// - On only when GEN_REPORT_DIR is set (scripts/game-service.sh sets ~/Library/Application Support/generals-engine/reports). The directory is created if missing.
// - Refuses to start when the directory is inside the repo checkout or contains it, is inside or contains GEN_ZH_DATA / GEN_GENERALS_DATA, or is inside the MEGA sync folder in the home directory
//   (the install lives in MEGA sync, and a report is a screenshot of a game that must not be synced there).
// - POST needs `X-Gen-Report-Write: 1` and an Origin naming the request's own host (CSRF), from loopback or GEN_GAME_PUBLIC_HOST; GEN_REPORT_ALLOWED_HOSTS (comma-separated
//   hostnames) adds the sites that proxy to this store (a static host's reverse proxy sends the page's own Origin and keeps its Host), and nothing else is let in; the body is capped; it must hold only
//   the five report file names, with real PNGs and JSON; the slug is `[a-z0-9-]{1,40}` (anything else becomes `report`). Nothing is overwritten: a taken folder name gets `-2`, `-3`...
// - Nothing is read back out except `status`: the CLI (`npm run reports`) reads the folder directly. TP-D5: player data stays on this machine.
// Node-only code: nothing in the browser bundle imports this file.

import { mkdir, rm, writeFile } from 'node:fs/promises';
import { mkdirSync, realpathSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve, basename } from 'node:path';
import type { Plugin } from 'vite';
import { ALLOWED_FILES, FILE_COMMANDS, FILE_CONTEXT, FILE_NOTES, REPORT_SCHEMA, REQUIRED_FILES, SLUG_PATTERN, isPng, reportStamp } from '../report/model.ts';
import { readStoredZip } from '../report/zip.ts';
import { LOOPBACK_HOSTS, hostName, isInside, readBody, sameOrigin, send } from './overlayStorePlugin.ts';

export const REPORTS_PREFIX = '/__gen/reports/';
export const REPORT_WRITE_HEADER = 'x-gen-report-write';
export const REPORT_SLUG_HEADER = 'x-gen-report-slug';
/** A 4K screenshot and its annotated copy are a few MB each; 96 MB leaves room for a long game's command log. */
export const REPORT_MAX_BYTES = 96 * 1024 * 1024;
const MAX_NOTES_BYTES = 256 * 1024;

export interface ReportStoreConfig {
  /** Real path of the reports directory. */
  dir: string;
  extraHosts: readonly string[];
  /**
   * Hostnames of other sites that front this store over a reverse proxy (a static host's reverse proxy, `GEN_REPORT_ALLOWED_HOSTS`): a request whose Host is one of them is accepted, and so is
   * a write whose Origin names one of them. Any other Origin is still refused.
   */
  allowedHosts: readonly string[];
}

/** The real path of `p`, or of its deepest existing ancestor with the missing tail appended (the directory may not exist yet). */
function realOfMaybeMissing(p: string): string {
  const abs = resolve(p);
  const tail: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      return join(realpathSync(cur), ...tail.reverse());
    } catch {
      const up = dirname(cur);
      if (up === cur) return abs;
      tail.push(basename(cur));
      cur = up;
    }
  }
}

/** Why `dir` (a real path) may not hold reports, or null. */
export function unsafeReason(dir: string, env: NodeJS.ProcessEnv, repoRoot: string, home: string = homedir()): string | null {
  const real = (p: string): string => realOfMaybeMissing(p);
  for (const key of ['GEN_ZH_DATA', 'GEN_GENERALS_DATA'] as const) {
    const data = env[key];
    if (!data) continue;
    const d = real(data);
    if (isInside(dir, d)) return `GEN_REPORT_DIR ${dir} is inside ${key} ${d}; refusing to write into the game data`;
    if (isInside(d, dir)) return `GEN_REPORT_DIR ${dir} contains ${key} ${d}; refusing to start`;
  }
  const repo = real(repoRoot);
  if (isInside(dir, repo)) return `GEN_REPORT_DIR ${dir} is inside the repo checkout ${repo}; reports are screenshots and never belong in git`;
  if (isInside(repo, dir)) return `GEN_REPORT_DIR ${dir} contains the repo checkout ${repo}; refusing to start`;
  const mega = real(join(home, 'MEGA'));
  if (isInside(dir, mega) || dir.split('/').includes('MEGA')) return `GEN_REPORT_DIR ${dir} is inside MEGA sync; reports stay on this machine (the Zero Hour install lives there)`;
  return null;
}

/**
 * The store's configuration from the environment, or null when it is off (GEN_REPORT_DIR unset). Creates the directory. Throws, so the server does not start, when the
 * directory is unsafe (see the header) or exists as something other than a directory.
 */
export function reportStoreConfig(env: NodeJS.ProcessEnv, repoRoot: string, home: string = homedir()): ReportStoreConfig | null {
  const raw = env.GEN_REPORT_DIR;
  if (!raw) return null;
  const planned = realOfMaybeMissing(raw);
  const before = unsafeReason(planned, env, repoRoot, home);
  if (before !== null) throw new Error(`report store: ${before}`);
  try {
    if (!statSync(planned).isDirectory()) throw new Error(`report store: GEN_REPORT_DIR ${planned} is not a directory`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    mkdirSync(planned, { recursive: true });
  }
  const dir = realpathSync(planned);
  const after = unsafeReason(dir, env, repoRoot, home);
  if (after !== null) throw new Error(`report store: ${after}`);
  const extra = env.GEN_GAME_PUBLIC_HOST;
  const allowedHosts = (env.GEN_REPORT_ALLOWED_HOSTS ?? '').split(',').map((h) => hostName(h.trim())).filter((h) => h !== '');
  return { dir, extraHosts: extra ? [extra] : [], allowedHosts };
}

/** Why a report's files are refused (null: they are a report), after the zip has been read. */
export function reportProblems(files: ReadonlyMap<string, Uint8Array>): string | null {
  for (const name of files.keys()) if (!ALLOWED_FILES.includes(name)) return `unexpected file "${name}"`;
  for (const name of REQUIRED_FILES) if (!files.has(name)) return `missing ${name}`;
  for (const [name, data] of files) {
    if (name.endsWith('.png') && !isPng(data)) return `${name} is not a PNG`;
    if (name === FILE_NOTES && data.length > MAX_NOTES_BYTES) return 'notes are too long';
  }
  for (const name of [FILE_CONTEXT, FILE_COMMANDS]) {
    const data = files.get(name);
    if (data === undefined) continue;
    let doc: unknown;
    try { doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); } catch { return `${name} is not JSON`; }
    if (name === FILE_CONTEXT && (typeof doc !== 'object' || doc === null || (doc as { schema?: unknown }).schema !== REPORT_SCHEMA)) return `${name} is not a ${REPORT_SCHEMA} document`;
  }
  return null;
}

/** An Origin whose hostname is one of the configured proxy-fronting hosts (a page served by static hosting and proxied here: the browser sends that host's Origin, not this host's). */
export function originAllowed(req: IncomingMessage, allowed: ReadonlySet<string>): boolean {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || origin === '' || origin === 'null') return false;
  try { return allowed.has(new URL(origin).hostname.toLowerCase()); } catch { return false; }
}


/** The request handler, separate from Vite so tests mount it on a plain http server. `now` names the folder. */
export function createReportStoreHandler(cfg: ReportStoreConfig, now: () => Date = () => new Date()) {
  const extra = new Set(cfg.extraHosts.map((h) => h.toLowerCase()));
  const proxied = new Set(cfg.allowedHosts.map((h) => h.toLowerCase()));
  return async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
    const url = req.url ?? '';
    const qs = url.indexOf('?');
    const pathname = qs >= 0 ? url.slice(0, qs) : url;
    if (!pathname.startsWith(REPORTS_PREFIX)) return next();
    try {
      const host = hostName(req.headers.host ?? '');
      if (!LOOPBACK_HOSTS.has(host) && !extra.has(host) && !proxied.has(host)) return send(res, 403, 'forbidden host');
      const rest = pathname.slice(REPORTS_PREFIX.length);
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, HEAD, POST');
        return send(res, 405, 'GET, HEAD and POST only');
      }
      if (rest === 'status') {
        if (req.method === 'POST') { req.resume(); return send(res, 405, 'read-only'); }
        return send(res, 200, JSON.stringify({ reports: true }), 'application/json');
      }
      if (rest !== '') return send(res, 403, 'forbidden path');
      if (req.method !== 'POST') return send(res, 405, 'POST a report here');

      if (req.headers[REPORT_WRITE_HEADER] !== '1') { req.resume(); return send(res, 403, `missing ${REPORT_WRITE_HEADER}: 1`); }
      if (!sameOrigin(req) && !originAllowed(req, proxied)) { req.resume(); return send(res, 403, 'cross-origin write refused'); }
      const body = await readBody(req, REPORT_MAX_BYTES);
      if (body === 'too-large') return send(res, 413, `larger than ${REPORT_MAX_BYTES} bytes`);
      let entries;
      try { entries = readStoredZip(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)); } catch (e) { return send(res, 400, e instanceof Error ? e.message : 'not a zip'); }
      const files = new Map<string, Uint8Array>();
      for (const e of entries) {
        if (files.has(e.name)) return send(res, 422, `duplicate file "${e.name}"`);
        files.set(e.name, e.data);
      }
      const problem = reportProblems(files);
      if (problem !== null) return send(res, 422, problem);

      const slugHeader = req.headers[REPORT_SLUG_HEADER];
      const slug = typeof slugHeader === 'string' && SLUG_PATTERN.test(slugHeader) ? slugHeader : 'report';
      // The folder name is claimed with a plain mkdir (EEXIST means taken, on every OS) and the files are written straight into it. Renaming a staged folder into place
      // fails with EPERM on Windows (a folder with fresh files in it, or a name already taken, reports EPERM rather than ENOTEMPTY/EEXIST), so there is no rename.
      const stamp = `${reportStamp(now())}-${slug}`;
      for (let n = 1; n <= 99; n++) {
        const id = n === 1 ? stamp : `${stamp}-${n}`;
        const target = join(cfg.dir, id);
        try {
          await mkdir(target);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue;
          throw e;
        }
        try {
          for (const [name, data] of files) await writeFile(join(target, name), data, { flag: 'wx' });
        } catch (e) {
          await rm(target, { recursive: true, force: true }).catch(() => undefined);
          throw e;
        }
        return send(res, 200, JSON.stringify({ id, dir: target }), 'application/json');
      }
      throw new Error('could not find a free report folder name');
    } catch (e) {
      if (!res.headersSent) send(res, 500, e instanceof Error ? e.message : 'error');
      else res.destroy();
    }
  };
}

/** Returns the plugin, or null when GEN_REPORT_DIR is unset (throws when it is unsafe, see `reportStoreConfig`). */
export function reportStorePlugin(repoRoot: string, env: NodeJS.ProcessEnv = process.env): Plugin | null {
  const cfg = reportStoreConfig(env, repoRoot);
  if (cfg === null) return null;
  const handler = createReportStoreHandler(cfg);
  const mount = (server: { middlewares: { use(fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void): void }; config: { logger: { info(m: string): void } } }): void => {
    server.middlewares.use((req, res, next) => { void handler(req, res, next); });
    server.config.logger.info(`[gen-report-store] issue reports are written under ${cfg.dir}`);
  };
  return {
    name: 'gen-report-store',
    apply: 'serve',
    configureServer: mount,
    // `vite preview` (the production build the game service serves) gets the same endpoint; it is middleware, never part of the bundle
    configurePreviewServer: mount,
  };
}
