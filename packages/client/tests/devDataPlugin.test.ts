// Runs the dev data handler on a real http server bound to 127.0.0.1, over a temp dir of
// synthetic files. Raw http.request is used so '..' and '%2e%2e' reach the handler un-normalised.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDataHandler, devDataPlugin, parseRange, resolveInside } from '../src/dev/devDataPlugin';

let dir: string;
let outside: string;
let server: http.Server;
let port: number;
const payload = Buffer.from(Array.from({ length: 256 }, (_, i) => i));

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'gen-dev-data-'));
  outside = mkdtempSync(join(tmpdir(), 'gen-dev-outside-'));
  mkdirSync(join(dir, 'zh', 'sub'), { recursive: true });
  mkdirSync(join(dir, 'base'));
  writeFileSync(join(dir, 'zh', 'W3D.big'), payload);
  writeFileSync(join(dir, 'zh', 'sub', 'a b.txt'), 'hello');
  writeFileSync(join(dir, 'zh', 'empty.bin'), '');
  writeFileSync(join(outside, 'secret.txt'), 'TOP SECRET');
  symlinkSync(join(outside, 'secret.txt'), join(dir, 'zh', 'link.txt'));
  const handler = createDataHandler({ zh: join(dir, 'zh'), base: join(dir, 'base') }, undefined, ['Viewer.Example.ts.net']);
  server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 418; res.end('next'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(dir, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

interface Res { status: number; headers: http.IncomingHttpHeaders; body: Buffer }
function get(path: string, headers: http.OutgoingHttpHeaders = {}, method = 'GET'): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}
const P = '/__gen/data/zh/';

describe('dev data plugin: traversal guard', () => {
  it.each([
    ['dot-dot segment', `${P}../base/x`],
    ['dot-dot to outside', `${P}sub/../../zh/W3D.big`],
    ['encoded dot-dot', `${P}%2e%2e/base/x`],
    ['encoded dot-dot upper', `${P}%2E%2E/base/x`],
    ['encoded slash', `${P}sub%2f..%2fW3D.big`],
    ['absolute path via empty segment', `${P}/etc/passwd`],
    ['absolute path encoded', `${P}%2Fetc%2Fpasswd`],
    ['backslash', `${P}sub%5C..%5CW3D.big`],
    ['NUL byte', `${P}W3D.big%00.txt`],
    ['malformed percent', `${P}%E0%A4%A`],
    ['single dot segment', `${P}./W3D.big`],
  ])('403 for %s', async (_name, path) => {
    const r = await get(path);
    expect(r.status).toBe(403);
    expect(r.body.toString()).not.toContain('TOP SECRET');
  });

  it('403 for a symlink that leaves the root', async () => {
    const r = await get(`${P}link.txt`);
    expect(r.status).toBe(403);
    expect(r.body.toString()).not.toContain('TOP SECRET');
  });

  it('serves the configured public host (tailnet front door), case-insensitively, with a port', async () => {
    const r = await get(`${P}W3D.big`, { Host: 'viewer.example.ts.net:7101' });
    expect(r.status).toBe(200);
    expect(r.body.length).toBe(256);
  });

  it('403 for a foreign Host header (DNS rebinding)', async () => {
    const r = await get(`${P}W3D.big`, { Host: 'evil.example.com' });
    expect(r.status).toBe(403);
  });

  it('serves a normal file and a name with a space', async () => {
    expect((await get(`${P}sub/a%20b.txt`)).body.toString()).toBe('hello');
    const r = await get(`${P}W3D.big`);
    expect(r.status).toBe(200);
    expect(r.body.equals(payload)).toBe(true);
    expect(r.headers['accept-ranges']).toBe('bytes');
  });

  it('resolveInside rejects a segment list that escapes', async () => {
    expect(await resolveInside(join(dir, 'zh'), ['..', 'base'])).toBeNull();
    expect(await resolveInside(join(dir, 'zh'), ['sub', 'a b.txt'])).toBe(join(realpathSync(join(dir, 'zh')), 'sub', 'a b.txt'));
  });
});

describe('dev data plugin: Range', () => {
  it('206 with the exact bytes and Content-Range', async () => {
    const r = await get(`${P}W3D.big`, { Range: 'bytes=16-23' });
    expect(r.status).toBe(206);
    expect(r.headers['content-range']).toBe('bytes 16-23/256');
    expect(r.headers['content-length']).toBe('8');
    expect([...r.body]).toEqual([16, 17, 18, 19, 20, 21, 22, 23]);
  });
  it('open-ended range reads to the end', async () => {
    const r = await get(`${P}W3D.big`, { Range: 'bytes=250-' });
    expect(r.status).toBe(206);
    expect([...r.body]).toEqual([250, 251, 252, 253, 254, 255]);
  });
  it('suffix range reads the last bytes', async () => {
    const r = await get(`${P}W3D.big`, { Range: 'bytes=-3' });
    expect([...r.body]).toEqual([253, 254, 255]);
    expect(r.headers['content-range']).toBe('bytes 253-255/256');
  });
  it('clamps an end past the file size', async () => {
    const r = await get(`${P}W3D.big`, { Range: 'bytes=254-9999' });
    expect(r.headers['content-range']).toBe('bytes 254-255/256');
    expect([...r.body]).toEqual([254, 255]);
  });
  it('416 for a start past the end, a reversed range, garbage and multi-range', async () => {
    for (const range of ['bytes=300-310', 'bytes=10-5', 'bytes=abc', 'bytes=0-1,4-5', 'items=0-1', 'bytes=-0']) {
      const r = await get(`${P}W3D.big`, { Range: range });
      expect(r.status, range).toBe(416);
      expect(r.headers['content-range']).toBe('bytes */256');
    }
  });
  it('HEAD returns the size without a body', async () => {
    const r = await get(`${P}W3D.big`, {}, 'HEAD');
    expect(r.status).toBe(200);
    expect(r.headers['content-length']).toBe('256');
    expect(r.body.length).toBe(0);
  });
  it('an empty file is served as 200 with no body', async () => {
    const r = await get(`${P}empty.bin`);
    expect(r.status).toBe(200);
    expect(r.body.length).toBe(0);
  });
});

describe('dev data plugin: routes', () => {
  it('lists a directory as JSON with sizes', async () => {
    const r = await get(P);
    expect(r.status).toBe(200);
    const list = JSON.parse(r.body.toString()) as Array<{ name: string; kind: string; size?: number }>;
    expect(list.find((e) => e.name === 'W3D.big')).toEqual({ name: 'W3D.big', kind: 'file', size: 256, mtime: Math.floor(statSync(join(dir, 'zh', 'W3D.big')).mtimeMs) });
    expect(list.find((e) => e.name === 'sub')).toEqual({ name: 'sub', kind: 'directory' });
  });
  it('reports status including whether a base dir is configured', async () => {
    expect(JSON.parse((await get('/__gen/data/status')).body.toString())).toEqual({ zh: true, base: true });
  });
  it('is read-only: POST and PUT get 405', async () => {
    expect((await get(`${P}W3D.big`, {}, 'POST')).status).toBe(405);
    expect((await get(`${P}new.txt`, {}, 'PUT')).status).toBe(405);
  });
  it('404 for a missing file and an unknown root; other URLs fall through to next()', async () => {
    expect((await get(`${P}nope.big`)).status).toBe(404);
    expect((await get('/__gen/data/other/x')).status).toBe(404);
    expect((await get('/index.html')).status).toBe(418);
  });
});

describe('parseRange', () => {
  it('returns null without a header and parses the three forms', () => {
    expect(parseRange(undefined, 10)).toBeNull();
    expect(parseRange('bytes=2-4', 10)).toEqual({ start: 2, end: 4 });
    expect(parseRange('bytes=8-', 10)).toEqual({ start: 8, end: 9 });
    expect(parseRange('bytes=-4', 10)).toEqual({ start: 6, end: 9 });
  });
  it('a suffix larger than the file means the whole file', () => {
    expect(parseRange('bytes=-50', 10)).toEqual({ start: 0, end: 9 });
  });
});

describe('devDataPlugin() gating', () => {
  it('is null unless GEN_ZH_DATA is set', () => {
    expect(devDataPlugin({})).toBeNull();
    expect(devDataPlugin({ GEN_ZH_DATA: '' })).toBeNull();
  });
  it('serve-only plugin when enabled', () => {
    const p = devDataPlugin({ GEN_ZH_DATA: dir });
    expect(p).not.toBeNull();
    expect(p?.apply).toBe('serve');
  });
});
