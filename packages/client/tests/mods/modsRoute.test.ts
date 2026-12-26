// The dev store's mods route, `/__gen/mods/<game>.json`, on a real http server bound to 127.0.0.1 over a temp directory, with the real `validateOverlay`.
// Raw http.request so '..' reaches the handler un-normalised. Failure proof: remove the If-Match check and the 409 test fails.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_MODS_BODY_BYTES, createOverlayStoreHandler } from '../../src/dev/overlayStorePlugin';
import { serializeModState } from '../../src/mods';
import type { ModState } from '../../src/mods';
import { blank, stateWith, withPatches } from './helpers';

let root: string;
let dir: string;
let outside: string;
let server: http.Server;
let port: number;

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'gen-mods-route-')));
  dir = join(root, 'overlays');
  outside = join(root, 'outside');
  mkdirSync(dir);
  mkdirSync(outside);
  const handler = createOverlayStoreHandler({ dir, extraHosts: [] });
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
const M = '/__gen/mods/';
const WRITE = { 'X-Gen-Overlay-Write': '1', Origin: 'http://127.0.0.1:7120', 'Content-Type': 'application/json', 'If-Match': '0' };
const put = (name: string, body: string, headers: http.OutgoingHttpHeaders = WRITE): Promise<Res> => call('PUT', `${M}${name}`, body, headers);
const stateText = (game: string, rev: number, mutate: (s: ModState) => ModState = (s) => s): string => serializeModState(mutate({ ...stateWith(blank('u2050-rules', 'cheap'), game), rev }));
const file = (game: string): string => join(dir, 'mods', `${game}.json`);

describe('mods route: guards', () => {
  it('a PUT without X-Gen-Overlay-Write is 403 and writes nothing', async () => {
    const { 'X-Gen-Overlay-Write': _drop, ...noHeader } = WRITE;
    expect((await put('g1.json', stateText('g1', 1), noHeader)).status).toBe(403);
    expect((await put('g1.json', stateText('g1', 1), { ...WRITE, 'X-Gen-Overlay-Write': '0' })).status).toBe(403);
    expect(existsSync(file('g1'))).toBe(false);
  });

  it('a PUT from another site, or with no Origin, is 403', async () => {
    for (const origin of ['http://evil.example', 'null', '']) expect((await put('g1.json', stateText('g1', 1), { ...WRITE, Origin: origin })).status, origin).toBe(403);
    const { Origin: _drop, ...noOrigin } = WRITE;
    expect((await put('g1.json', stateText('g1', 1), noOrigin)).status).toBe(403);
    expect(existsSync(file('g1'))).toBe(false);
  });

  it('a request for another host is 403 (the data plugin\'s allowlist)', async () => {
    expect((await call('GET', `${M}g1.json`, undefined, { Host: 'evil.example' })).status).toBe(403);
  });

  it('a body over 1 MB is 413', async () => {
    const big = stateText('g1', 1, (s) => ({ ...s, favorites: ['x'.repeat(MAX_MODS_BODY_BYTES)] }));
    expect(Buffer.byteLength(big)).toBeGreaterThan(MAX_MODS_BODY_BYTES);
    expect((await put('g1.json', big)).status).toBe(413);
    expect(existsSync(file('g1'))).toBe(false);
  });

  it('"../" in the name is 400, raw or encoded, and so is anything that is not <game>.json', async () => {
    for (const p of ['../x.json', '..%2Fx.json', '%2e%2e%2Fx.json', 'sub/x.json', 'sub%2Fx.json', 'UPPER.json', 'a_b.json', 'g1.txt', '.hidden.json', 'g1.json.prev']) {
      expect((await put(p, stateText('g1', 1))).status, `PUT ${p}`).toBe(400);
      expect((await call('GET', `${M}${p}`)).status, `GET ${p}`).toBe(400);
    }
    expect(readdirSync(root).sort()).toEqual(['outside', 'overlays']);
  });

  it('only GET, HEAD and PUT; a missing If-Match is 400', async () => {
    expect((await call('DELETE', `${M}g1.json`, undefined, WRITE)).status).toBe(405);
    const { 'If-Match': _drop, ...noMatch } = WRITE;
    expect((await put('g1.json', stateText('g1', 1), noMatch)).status).toBe(400);
    expect((await put('g1.json', stateText('g1', 1), { ...WRITE, 'If-Match': 'abc' })).status).toBe(400);
  });

  it('a name that is a symlink to somewhere else is never followed', async () => {
    mkdirSync(join(dir, 'mods'), { recursive: true });
    writeFileSync(join(outside, 'secret.json'), '{"secret":true}');
    symlinkSync(join(outside, 'secret.json'), join(dir, 'mods', 'link.json'));
    expect((await call('GET', `${M}link.json`)).status).toBe(404);
    expect((await put('link.json', stateText('link', 1))).status).toBe(403);
    expect(readFileSync(join(outside, 'secret.json'), 'utf8')).toBe('{"secret":true}');
  });
});

describe('mods route: the document', () => {
  it('not JSON, not a mod state, an invalid profile (with its issue), another game\'s file and a wrong rev are each 400 and write nothing', async () => {
    expect((await put('g2.json', '{nope')).status).toBe(400);
    const notState = await put('g2.json', JSON.stringify({ schema: 'gen.overlay/1' }));
    expect(notState.status).toBe(400);
    expect(notState.body).toContain("schema: schema is not gen.modstate/0");
    const bad = await put('g2.json', stateText('g2', 1, (s) => {
      const p = s.profiles[0]!;
      return { ...s, profiles: [{ ...p, overlay: withPatches([{ op: 'zap' } as never], 'u2050-rules', 'cheap') }] };
    }));
    expect(bad.status).toBe(400);
    expect(bad.body).toContain('profiles[0].overlay: bad-op');
    const other = await put('g2.json', stateText('g3', 1));
    expect([other.status, other.body]).toEqual([400, 'the document is for game "g3", the file is g2.json']);
    const rev = await put('g2.json', stateText('g2', 5));
    expect([rev.status, rev.body]).toEqual([400, 'rev must be If-Match + 1 (1), not 5']);
    expect(existsSync(file('g2'))).toBe(false);
  });
});

describe('mods route: reading, writing and revisions', () => {
  it('nothing saved is 404; the first PUT (If-Match 0, rev 1) writes the document; GET and HEAD read it back', async () => {
    expect((await call('GET', `${M}g4.json`)).status).toBe(404);
    const first = stateText('g4', 1);
    const r = await put('g4.json', first);
    expect([r.status, JSON.parse(r.body)]).toEqual([200, { saved: 'g4.json', rev: 1 }]);
    expect(readFileSync(file('g4'), 'utf8')).toBe(first);
    expect(existsSync(`${file('g4')}.prev`)).toBe(false);
    expect((await call('GET', `${M}g4.json`)).body).toBe(first);
    expect((await call('HEAD', `${M}g4.json`)).status).toBe(200);
  });

  it('a second PUT with If-Match 1 and rev 2 replaces it atomically and keeps the first as .prev; no temp file is left', async () => {
    const first = readFileSync(file('g4'), 'utf8');
    const second = stateText('g4', 2, (s) => ({ ...s, favorites: ['u2050.Bison'] }));
    expect((await put('g4.json', second, { ...WRITE, 'If-Match': '1' })).status).toBe(200);
    expect(readFileSync(file('g4'), 'utf8')).toBe(second);
    expect(readFileSync(`${file('g4')}.prev`, 'utf8')).toBe(first);
    expect(readdirSync(join(dir, 'mods')).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('a stale If-Match is 409 with the stored document as the body, and nothing changes', async () => {
    const stored = readFileSync(file('g4'), 'utf8');
    const r = await put('g4.json', stateText('g4', 2, (s) => ({ ...s, favorites: ['u2050.Anvil'] })), { ...WRITE, 'If-Match': '1' });
    expect(r.status).toBe(409);
    expect(r.body).toBe(stored);
    // a client that thinks nothing is saved is stale too
    expect((await put('g4.json', stateText('g4', 1), WRITE)).status).toBe(409);
    expect(readFileSync(file('g4'), 'utf8')).toBe(stored);
  });

  it('two PUTs racing on the same revision: exactly one wins', async () => {
    const results = await Promise.all([
      put('g5.json', stateText('g5', 1, (s) => ({ ...s, favorites: ['a'] }))),
      put('g5.json', stateText('g5', 1, (s) => ({ ...s, favorites: ['b'] }))),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const stored = JSON.parse(readFileSync(file('g5'), 'utf8')) as ModState;
    expect([stored.rev, stored.favorites.length]).toEqual([1, 1]);
  });

  it('the status route says the store keeps mods, and the overlay routes still work beside it', async () => {
    expect(JSON.parse((await call('GET', '/__gen/overlays/status')).body)).toEqual({ overlays: true, mods: true });
    // the mods directory is not an overlay file: it is not listed
    expect(JSON.parse((await call('GET', '/__gen/overlays/')).body)).toEqual([]);
    expect((await call('GET', '/elsewhere')).status).toBe(418);
  });
});
