// The dev report store (reportStorePlugin.ts) on a real http server bound to 127.0.0.1 over temp directories: the directories it refuses, the requests it refuses, and the
// folder a good report becomes. Raw http.request so the headers are exactly what the test says.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createReportStoreHandler, reportProblems, reportStoreConfig, reportStorePlugin } from '../../src/dev/reportStorePlugin';
import { makeZip, readStoredZip } from '../../src/report/zip';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const CONTEXT = enc(JSON.stringify({ schema: 'gen.report/1', createdAt: '2026-10-21T12:00:00.000Z' }));
const goodFiles = (): { name: string; data: Uint8Array }[] => [
  { name: 'notes.md', data: enc('Tags: ui\n\nhello\n') }, { name: 'context.json', data: CONTEXT },
  { name: 'screenshot.png', data: PNG }, { name: 'annotated.png', data: PNG }, { name: 'commands.json', data: enc('{"commands":[]}') },
];

let root: string;
let repo: string;
let install: string;
let home: string;
let reports: string;
let server: http.Server;
let port: number;
let stamp = new Date(2026, 9, 21, 15, 30, 12);

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'gen-report-store-')));
  repo = join(root, 'repo');
  install = join(root, 'Zero Hour');
  home = join(root, 'home');
  reports = join(root, 'out', 'reports');
  for (const d of [repo, join(repo, 'sub'), install, join(install, 'Data'), join(home, 'MEGA', 'x')]) mkdirSync(d, { recursive: true });
  const cfg = reportStoreConfig({ GEN_REPORT_DIR: reports }, repo, home);
  const handler = createReportStoreHandler({ dir: cfg?.dir ?? '', extraHosts: ['Game.Example.ts.net'], allowedHosts: ['Proxy.Example.ts.net'] }, () => stamp);
  server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 418; res.end('next'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

interface Res { status: number; body: string }
function call(method: string, path: string, body?: Uint8Array, headers: http.OutgoingHttpHeaders = {}): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { ...(body !== undefined ? { 'Content-Length': body.length } : {}), ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const WRITE = { 'X-Gen-Report-Write': '1', Origin: 'http://127.0.0.1:7120', 'X-Gen-Report-Slug': 'barracks-icon' };
const post = (zip: Uint8Array, headers: http.OutgoingHttpHeaders = WRITE): Promise<Res> => call('POST', '/__gen/reports/', zip, headers);

describe('the directory it will write to', () => {
  it('is off without GEN_REPORT_DIR, and makes the directory when it is on', () => {
    expect(reportStoreConfig({}, repo, home)).toBeNull();
    expect(reportStorePlugin(repo, {})).toBeNull();
    expect(existsSync(reports)).toBe(true);
  });
  const refuses = (dir: string, env: NodeJS.ProcessEnv = {}): (() => unknown) => () => reportStoreConfig({ GEN_REPORT_DIR: dir, ...env }, repo, home);
  it('refuses the repo checkout, anything inside it, and a directory that contains it', () => {
    expect(refuses(repo)).toThrow(/inside the repo checkout/);
    expect(refuses(join(repo, 'sub'))).toThrow(/inside the repo checkout/);
    expect(refuses(join(repo, 'does', 'not', 'exist'))).toThrow(/inside the repo checkout/);
    expect(existsSync(join(repo, 'does'))).toBe(false); // refused before anything was created
    expect(refuses(root)).toThrow(/contains the repo checkout/);
  });
  it('refuses the Zero Hour install, anything inside it, and a directory that contains it', () => {
    expect(refuses(install, { GEN_ZH_DATA: install })).toThrow(/inside GEN_ZH_DATA/);
    expect(refuses(join(install, 'Data'), { GEN_ZH_DATA: install })).toThrow(/inside GEN_ZH_DATA/);
    expect(refuses(join(install, 'Data'), { GEN_GENERALS_DATA: install })).toThrow(/inside GEN_GENERALS_DATA/);
    expect(refuses(root, { GEN_ZH_DATA: install })).toThrow(/contains GEN_ZH_DATA|contains the repo/);
  });
  it('refuses MEGA sync, where the install lives', () => {
    expect(refuses(join(home, 'MEGA', 'x'))).toThrow(/MEGA/);
    expect(refuses(join(home, 'MEGA', 'new-dir'))).toThrow(/MEGA/);
  });
  it('sees through a symlink that leads into the repo', () => {
    const link = join(root, 'link-to-repo');
    symlinkSync(join(repo, 'sub'), link);
    expect(refuses(link)).toThrow(/inside the repo checkout/);
    expect(refuses(join(link, 'deeper'))).toThrow(/inside the repo checkout/);
  });
  it('refuses a path that is a file', () => {
    const f = join(root, 'a-file');
    writeFileSync(f, 'x');
    expect(refuses(f)).toThrow(/not a directory/);
  });
});

describe('what it accepts', () => {
  it('answers the status probe, and passes other paths on', async () => {
    const s = await call('GET', '/__gen/reports/status');
    expect(s.status).toBe(200);
    expect(JSON.parse(s.body)).toEqual({ reports: true });
    expect((await call('GET', '/other')).status).toBe(418);
  });
  it('writes a good report as <timestamp>-<slug>/ with exactly its files, byte for byte', async () => {
    const res = await post(makeZip(goodFiles()));
    expect(res.status).toBe(200);
    const out = JSON.parse(res.body) as { id: string; dir: string };
    expect(out.id).toBe('20261021-153012-barracks-icon');
    expect(out.dir).toBe(join(realpathSync(reports), out.id));
    expect(readdirSync(out.dir).sort()).toEqual(['annotated.png', 'commands.json', 'context.json', 'notes.md', 'screenshot.png']);
    expect([...readFileSync(join(out.dir, 'screenshot.png'))]).toEqual([...PNG]);
    expect(readFileSync(join(out.dir, 'notes.md'), 'utf8')).toBe('Tags: ui\n\nhello\n');
    expect(readdirSync(realpathSync(reports)).filter((n) => n.startsWith('.incoming'))).toEqual([]);
  });
  it('never overwrites: a taken folder name gets -2, then -3', async () => {
    const a = JSON.parse((await post(makeZip(goodFiles()))).body) as { id: string };
    const b = JSON.parse((await post(makeZip(goodFiles()))).body) as { id: string };
    expect(a.id).toBe('20261021-153012-barracks-icon-2');
    expect(b.id).toBe('20261021-153012-barracks-icon-3');
  });
  it('a slug that is not [a-z0-9-] becomes "report"; the page cannot name a path', async () => {
    stamp = new Date(2026, 9, 21, 16, 0, 0);
    for (const bad of ['../../evil', 'UPPER', 'a/b', '', 'x'.repeat(41)]) {
      const r = await post(makeZip(goodFiles()), { ...WRITE, 'X-Gen-Report-Slug': bad });
      expect(r.status).toBe(200);
      expect((JSON.parse(r.body) as { id: string }).id).toMatch(/^20261021-160000-report(-\d+)?$/);
    }
    expect(existsSync(join(root, 'evil'))).toBe(false);
  });
  it('a report without a command log (no sim ran) is fine', async () => {
    const r = await post(makeZip(goodFiles().filter((f) => f.name !== 'commands.json')));
    expect(r.status).toBe(200);
  });
});

describe('what it refuses', () => {
  const before = (): number => readdirSync(realpathSync(reports)).length;
  it('a POST without the write header, from another origin, with no origin, or from another host', async () => {
    const n = before();
    const zip = makeZip(goodFiles());
    const { 'X-Gen-Report-Write': _w, ...noHeader } = WRITE;
    expect((await post(zip, noHeader)).status).toBe(403);
    expect((await post(zip, { ...WRITE, Origin: 'http://evil.example' })).status).toBe(403);
    const { Origin: _o, ...noOrigin } = WRITE;
    expect((await post(zip, noOrigin)).status).toBe(403);
    expect((await post(zip, { ...WRITE, Host: 'evil.example' })).status).toBe(403);
    expect(before()).toBe(n);
  });
  it('accepts the configured public host', async () => {
    const r = await post(makeZip(goodFiles()), { ...WRITE, Host: 'game.example.ts.net:7111', Origin: 'https://game.example.ts.net:7111' });
    expect(r.status).toBe(200);
  });
  it('accepts a write proxied from a configured site: that site\'s Origin, with its Host kept or rewritten to the store\'s', async () => {
    const kept = await post(makeZip(goodFiles()), { ...WRITE, Host: 'proxy.example.ts.net:7140', Origin: 'https://proxy.example.ts.net:7140' });
    expect(kept.status).toBe(200);
    const rewritten = await post(makeZip(goodFiles()), { ...WRITE, Host: 'game.example.ts.net:7111', Origin: 'https://proxy.example.ts.net:7140' });
    expect(rewritten.status).toBe(200);
    expect((await call('GET', '/__gen/reports/status', undefined, { Host: 'proxy.example.ts.net:7140' })).status).toBe(200);
  });
  it('still refuses a foreign Origin through the proxy, and the proxy host\'s Origin sent to an unlisted host', async () => {
    const n = before();
    const zip = makeZip(goodFiles());
    expect((await post(zip, { ...WRITE, Host: 'proxy.example.ts.net:7140', Origin: 'https://evil.example' })).status).toBe(403);
    expect((await post(zip, { ...WRITE, Host: 'proxy.example.ts.net:7140', Origin: 'null' })).status).toBe(403);
    expect((await post(zip, { ...WRITE, Host: 'proxy.example.ts.net:7140' , 'X-Gen-Report-Write': '0' })).status).toBe(403);
    expect((await post(zip, { ...WRITE, Host: 'other.example', Origin: 'https://proxy.example.ts.net:7140' })).status).toBe(403);
    expect(before()).toBe(n);
  });
  it('reads GEN_REPORT_ALLOWED_HOSTS as a comma list of hostnames (ports and case ignored)', () => {
    const cfg = reportStoreConfig({ GEN_REPORT_DIR: reports, GEN_REPORT_ALLOWED_HOSTS: ' Proxy.X.ts.net:7140 ,b.example,' }, repo, home);
    expect(cfg?.allowedHosts).toEqual(['proxy.x.ts.net', 'b.example']);
    expect(reportStoreConfig({ GEN_REPORT_DIR: reports }, repo, home)?.allowedHosts).toEqual([]);
  });
  it('methods and paths other than status and POST /', async () => {
    expect((await call('PUT', '/__gen/reports/')).status).toBe(405);
    expect((await call('DELETE', '/__gen/reports/x')).status).toBe(405);
    expect((await call('GET', '/__gen/reports/../secret')).status).toBe(403);
    expect((await call('GET', '/__gen/reports/20261021-153012-barracks-icon/context.json')).status).toBe(403);
    expect((await call('GET', '/__gen/reports/')).status).toBe(405);
  });
  it('a body that is not a zip, a missing file, an extra file, a path in a name, a non-PNG, and a context that is not a report', async () => {
    const n = before();
    expect((await post(enc('this is not a zip at all, but it is long enough'))).status).toBe(400);
    expect((await post(makeZip(goodFiles().filter((f) => f.name !== 'screenshot.png')))).body).toBe('missing screenshot.png');
    expect((await post(makeZip([...goodFiles(), { name: 'extra.txt', data: enc('x') }]))).body).toBe('unexpected file "extra.txt"');
    expect((await post(makeZip([...goodFiles(), { name: '../escape.png', data: PNG }]))).body).toBe('unexpected file "../escape.png"');
    expect((await post(makeZip([...goodFiles(), { name: 'sub/notes.md', data: enc('x') }]))).status).toBe(422);
    expect((await post(makeZip(goodFiles().map((f) => (f.name === 'annotated.png' ? { ...f, data: enc('not a png at all') } : f))))).body).toBe('annotated.png is not a PNG');
    expect((await post(makeZip(goodFiles().map((f) => (f.name === 'context.json' ? { ...f, data: enc('{"schema":"other"}') } : f))))).body).toBe('context.json is not a gen.report/1 document');
    expect((await post(makeZip(goodFiles().map((f) => (f.name === 'context.json' ? { ...f, data: enc('{nope') } : f))))).body).toBe('context.json is not JSON');
    expect((await post(makeZip([...goodFiles(), goodFiles()[0] as { name: string; data: Uint8Array }]))).body).toBe('duplicate file "notes.md"');
    expect(before()).toBe(n);
  });
  it('the same checks are available without a server', () => {
    const files = new Map(goodFiles().map((f) => [f.name, f.data]));
    expect(reportProblems(files)).toBeNull();
    files.delete('notes.md');
    expect(reportProblems(files)).toBe('missing notes.md');
    expect(readStoredZip(makeZip(goodFiles()))).toHaveLength(5);
  });
});
