// The opt-in overlay write endpoint (M7 WP-B, plan 9.4, decision M7-D7) on a real http server bound to 127.0.0.1, over temp directories of
// synthetic files. Raw http.request so '..' and '%2e%2e' reach the handler un-normalised. Mutations B3 (path escape), B4 (overlays inside
// the install) and B5 (PUT without the header) fail the named tests.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { OverlayIssue } from '@threat-command/packs';
import { MAX_BODY_BYTES, createOverlayStoreHandler, overlayStoreConfig, overlayStorePlugin } from '../../src/dev/overlayStorePlugin';

let root: string;
let dir: string;
let outside: string;
let server: http.Server;
let port: number;

const doc = (id: string, extra: Record<string, unknown> = {}): string => JSON.stringify({ schema: 'gen.overlay/1', id, label: id, targets: { pack: 'zh-rules', schema: '^3' }, patches: [], ...extra }, null, 2) + '\n';
// the real validateOverlay is WP-A's; these tests pin the endpoint's own guards with a validator that refuses one marker
const validate = (d: unknown): OverlayIssue[] => ((d as { label?: string }).label === 'refuse-me' ? [{ severity: 'error', code: 'bad-op', overlay: 'x', patch: 0, at: 'patches[0].op', message: 'unknown op' }] : []);

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'gen-overlay-store-')));
  dir = join(root, 'overlays');
  outside = join(root, 'outside');
  mkdirSync(dir);
  mkdirSync(outside);
  mkdirSync(join(dir, 'sub'));
  writeFileSync(join(outside, 'secret.json'), '{"secret":true}');
  writeFileSync(join(dir, 'kept.json'), doc('kept'));
  writeFileSync(join(dir, 'notes.txt'), 'not an overlay');
  symlinkSync(join(outside, 'secret.json'), join(dir, 'link.json'));
  const handler = createOverlayStoreHandler({ dir, extraHosts: ['Game.Example.ts.net'] }, validate);
  server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 418; res.end('next'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

interface Res { status: number; body: string }
function call(method: string, path: string, body?: string, headers: http.OutgoingHttpHeaders = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...(body !== undefined ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const P = '/__gen/overlays/';
const WRITE = { 'X-Gen-Overlay-Write': '1', Origin: 'http://127.0.0.1:7120', 'Content-Type': 'application/json' };
const put = (name: string, body: string, headers: http.OutgoingHttpHeaders = WRITE): Promise<Res> => call('PUT', `${P}${name}`, body, headers);

describe('overlayStore', () => {
  it('refuses a path escape', async () => {
    // traversal and nesting, raw and encoded
    for (const p of ['../outside/secret.json', '..%2Foutside%2Fsecret.json', '%2e%2e%2Foutside%2Fsecret.json', 'sub/x.json', 'sub%2Fx.json', '%2Fetc%2Fpasswd']) {
      expect((await call('GET', `${P}${p}`)).status, `GET ${p}`).toBe(403);
      expect((await put(p, doc('x'))).status, `PUT ${p}`).toBe(403);
    }
    // a symlink inside the directory that leads out of it is never followed, for reading or writing
    expect((await call('GET', `${P}link.json`)).status).toBe(403);
    expect((await put('link.json', doc('link'))).status).toBe(403);
    expect(readFileSync(join(outside, 'secret.json'), 'utf8')).toBe('{"secret":true}');
    // only <id>.json names
    for (const p of ['notes.txt', 'kept.json.prev', '.kept.json', 'Kept.json', 'a_b.json']) expect((await call('GET', `${P}${p}`)).status, p).toBe(403);
    expect(existsSync(join(root, 'x.json'))).toBe(false);
    expect(existsSync(join(dir, 'sub', 'x.json'))).toBe(false);
  });

  it('refuses to start inside the install (both directions)', () => {
    const install = join(root, 'install');
    mkdirSync(join(install, 'presets'), { recursive: true });
    const repo = join(root, 'repo');
    mkdirSync(join(repo, 'overlays'), { recursive: true });
    expect(() => overlayStoreConfig({ GEN_OVERLAY_DIR: join(install, 'presets'), GEN_ZH_DATA: install }, repo)).toThrow(/inside GEN_ZH_DATA/);
    expect(() => overlayStoreConfig({ GEN_OVERLAY_DIR: root, GEN_ZH_DATA: install }, repo)).toThrow(/contains GEN_ZH_DATA/);
    expect(() => overlayStoreConfig({ GEN_OVERLAY_DIR: install, GEN_ZH_DATA: install }, repo)).toThrow(/inside GEN_ZH_DATA/);
    expect(() => overlayStoreConfig({ GEN_OVERLAY_DIR: join(install, 'presets'), GEN_GENERALS_DATA: install }, repo)).toThrow(/inside GEN_GENERALS_DATA/);
    // through a symlink too (real paths are compared)
    symlinkSync(join(install, 'presets'), join(root, 'presets-link'));
    expect(() => overlayStoreConfig({ GEN_OVERLAY_DIR: join(root, 'presets-link'), GEN_ZH_DATA: install }, repo)).toThrow(/inside GEN_ZH_DATA/);
    expect(() => overlayStoreConfig({ GEN_OVERLAY_DIR: join(repo, 'overlays') }, repo)).toThrow(/inside the repo/);
    expect(overlayStoreConfig({ GEN_OVERLAY_DIR: dir, GEN_ZH_DATA: install, GEN_GAME_PUBLIC_HOST: 'h.ts.net' }, repo)).toEqual({ dir, extraHosts: ['h.ts.net'] });
  });

  it('is off unless GEN_OVERLAY_DIR names an existing directory, and serve-only', () => {
    expect(overlayStoreConfig({}, root)).toBeNull();
    expect(overlayStoreConfig({ GEN_OVERLAY_DIR: join(root, 'missing') }, root)).toBeNull();
    expect(overlayStoreConfig({ GEN_OVERLAY_DIR: join(dir, 'kept.json') }, root)).toBeNull();
    expect(overlayStorePlugin(join(root, 'repo'), {})).toBeNull();
    expect(overlayStorePlugin(join(root, 'elsewhere'), { GEN_OVERLAY_DIR: dir })?.apply).toBe('serve');
  });

  it('a PUT without X-Gen-Overlay-Write is 403', async () => {
    const r = await put('fresh.json', doc('fresh'), { Origin: 'http://127.0.0.1:7120', 'Content-Type': 'application/json' });
    expect(r.status).toBe(403);
    expect(existsSync(join(dir, 'fresh.json'))).toBe(false);
    expect((await put('fresh.json', doc('fresh'), { ...WRITE, 'X-Gen-Overlay-Write': '0' })).status).toBe(403);
  });

  it('a PUT from another site is 403 (Origin must name the request host)', async () => {
    for (const origin of ['http://evil.example', 'null', '']) expect((await put('fresh.json', doc('fresh'), { ...WRITE, Origin: origin })).status, origin).toBe(403);
    const { Origin: _drop, ...noOrigin } = WRITE;
    expect((await put('fresh.json', doc('fresh'), noOrigin)).status).toBe(403);
    expect(existsSync(join(dir, 'fresh.json'))).toBe(false);
  });

  it('a PUT writes atomically, keeps the previous version as .prev, and GET reads it back (AC4.3 through the dev endpoint)', async () => {
    const first = doc('owner-crusader-buff', { patches: [{ op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'cost.money', value: 700 }] });
    const second = doc('owner-crusader-buff', { patches: [{ op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'cost.money', value: 675 }] });
    expect((await put('owner-crusader-buff.json', first)).status).toBe(200);
    expect(existsSync(join(dir, 'owner-crusader-buff.json.prev'))).toBe(false);
    expect((await put('owner-crusader-buff.json', second)).status).toBe(200);
    expect(readFileSync(join(dir, 'owner-crusader-buff.json'), 'utf8')).toBe(second);
    expect(readFileSync(join(dir, 'owner-crusader-buff.json.prev'), 'utf8')).toBe(first);
    expect((await call('GET', `${P}owner-crusader-buff.json`)).body).toBe(second);
    // no temp file is left behind
    const list = JSON.parse((await call('GET', P)).body) as { id: string; name: string }[];
    expect(list.map((f) => f.name)).toEqual(['kept.json', 'owner-crusader-buff.json']);
  });

  it('a PUT that is not a valid overlay, or not its own file name, is refused and writes nothing', async () => {
    expect((await put('mine.json', '{nope')).status).toBe(400);
    expect((await put('mine.json', doc('other'))).status).toBe(422);
    expect((await put('mine.json', doc('mine', { schema: 'gen.overlay/2' }))).status).toBe(422);
    const refused = await put('mine.json', doc('mine', { label: 'refuse-me' }));
    expect([refused.status, refused.body]).toEqual([422, 'bad-op at patches[0].op: unknown op']);
    expect(existsSync(join(dir, 'mine.json'))).toBe(false);
  });

  it('with the real validateOverlay (the default) a bad patch is 422 with its code and place, and a good one is written', async () => {
    const real = createOverlayStoreHandler({ dir, extraHosts: [] });
    const srv = http.createServer((req, res) => { void real(req, res, () => { res.statusCode = 418; res.end('next'); }); });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const p2 = (srv.address() as AddressInfo).port;
    const send = (name: string, body: string): Promise<Res> => new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: p2, path: `${P}${name}`, method: 'PUT', headers: { ...WRITE, 'Content-Length': Buffer.byteLength(body) } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      });
      req.on('error', reject);
      req.end(body);
    });
    try {
      const bad = await send('real-bad.json', doc('real-bad', { patches: [{ op: 'remove', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'cost.money' }] }));
      expect([bad.status, bad.body.startsWith('bad-op at patches[0].op')]).toEqual([422, true]);
      expect(existsSync(join(dir, 'real-bad.json'))).toBe(false);
      const good = await send('real-good.json', doc('real-good', { patches: [{ op: 'set', kind: 'objects', entry: 'zh.AmericaTankCrusader', path: 'cost.money', value: 675 }] }));
      expect(good.status).toBe(200);
      expect(existsSync(join(dir, 'real-good.json'))).toBe(true);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  it('a body over 256 KB is 413', async () => {
    const big = doc('big', { description: 'x'.repeat(MAX_BODY_BYTES) });
    expect((await put('big.json', big)).status).toBe(413);
    expect(existsSync(join(dir, 'big.json'))).toBe(false);
  });

  it('HEAD answers like GET without a body; the list leaves out .prev, temp and other files', async () => {
    writeFileSync(join(dir, '.temp.json.1.tmp'), 'x');
    const head = await call('HEAD', `${P}kept.json`);
    expect([head.status, head.body]).toEqual([200, '']);
    const names = (JSON.parse((await call('GET', P)).body) as { name: string }[]).map((f) => f.name);
    expect(names.every((n) => /^[a-z0-9][a-z0-9-]*\.json$/.test(n))).toBe(true);
    expect(names).toContain('kept.json');
  });

  it('status, list and read; no DELETE; a foreign host is refused; other paths pass through', async () => {
    expect(JSON.parse((await call('GET', `${P}status`)).body)).toEqual({ overlays: true, mods: true });
    expect((await call('GET', `${P}kept.json`)).body).toBe(doc('kept'));
    expect((await call('GET', `${P}missing.json`)).status).toBe(404);
    expect((await call('DELETE', `${P}kept.json`)).status).toBe(405);
    expect(existsSync(join(dir, 'kept.json'))).toBe(true);
    expect((await call('GET', `${P}status`, undefined, { Host: 'evil.example' })).status).toBe(403);
    expect((await call('GET', `${P}status`, undefined, { Host: 'game.example.ts.net:7111' })).status).toBe(200);
    expect((await call('GET', '/__gen/data/status')).status).toBe(418);
  });
});
