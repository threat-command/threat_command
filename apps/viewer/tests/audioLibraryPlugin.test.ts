// The Audio Library dev endpoints (apps/viewer/dev/audioLibraryPlugin.ts) on a real http server bound to 127.0.0.1, over temp
// directories of synthetic files. Raw http.request so '..' and '%2e%2e' reach the handler un-normalised.
// Mutations caught: no write serialisation -> "serialises concurrent writes"; no real-path audio check -> "serves audio files
// only"; null not clearing in mergeEntry -> "PUT merges fields, null clears"; no same-origin check -> "refuses writes without the
// header or from another origin". Dropping the name-based audio check alone is an equivalent mutant (the real-path check refuses).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { audioLibraryConfig, createAudioLibraryHandler } from '../dev/audioLibraryPlugin';
import type { AudioLibraryConfig } from '../dev/audioLibraryPlugin';

let root: string;
let lib: string;
let reviewFile: string;
const servers: http.Server[] = [];

const WAV = Buffer.concat([Buffer.from('RIFF....WAVEfmt '), Buffer.alloc(200, 7)]);

async function serve(cfg: AudioLibraryConfig): Promise<number> {
  const handler = createAudioLibraryHandler(cfg);
  const server = http.createServer((req, res) => { void handler(req, res, () => { res.statusCode = 418; res.end('next'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return (server.address() as AddressInfo).port;
}

let port: number;

const REQUESTS_DOC = { format: 'gen.audio-review-requests/1', updated: '2026-10-25', groups: [{ id: 'g1', title: 'First group', note: 'Question?', items: [{ id: 'a', note: 'why' }] }] };
const FIXTURE_REQUESTS = { format: 'gen.audio-review-requests/1', groups: [{ id: 'fx', title: 'Fixture group', items: [{ id: 'fixture-item' }] }] };

beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'gen-audio-lib-')));
  lib = join(root, 'lib');
  mkdirSync(join(lib, 'sfx', 'Prepared SFX & Co'), { recursive: true });
  mkdirSync(join(root, 'outside'));
  writeFileSync(join(lib, 'sfx', 'Prepared SFX & Co', 'laser 01.wav'), WAV);
  writeFileSync(join(lib, 'sfx', 'loop.ogg'), Buffer.from('OggS-synthetic'));
  writeFileSync(join(lib, 'sfx', 'notes.txt'), 'not audio');
  writeFileSync(join(root, 'outside', 'secret.wav'), 'SECRET');
  symlinkSync(join(root, 'outside', 'secret.wav'), join(lib, 'escape.wav'));
  symlinkSync(join(lib, 'sfx', 'notes.txt'), join(lib, 'fake.wav'));
  writeFileSync(join(root, 'catalog.json'), JSON.stringify({ format: 'gen.audio-library/1', items: [{ id: 'a', path: 'sfx/loop.ogg' }] }));
  writeFileSync(join(root, 'review-requests.json'), JSON.stringify(REQUESTS_DOC));
  writeFileSync(join(root, 'requests-fixture.json'), JSON.stringify(FIXTURE_REQUESTS));
  reviewFile = join(root, 'state', 'nested', 'audio-review.json'); // the directory does not exist yet
  port = await serve({ library: lib, catalog: join(root, 'catalog.json'), fixture: join(root, 'missing-fixture.json'), requests: join(root, 'review-requests.json'), requestsFixture: join(root, 'requests-fixture.json'), review: reviewFile, reviewError: null, extraHosts: ['devhost.example.ts.net'] });
});
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
  rmSync(root, { recursive: true, force: true });
});

interface Res { status: number; body: Buffer; headers: http.IncomingHttpHeaders }
function call(method: string, path: string, body?: string, headers: http.OutgoingHttpHeaders = {}, p = port): Promise<Res> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: p, path, method, headers: { ...(body !== undefined ? { 'Content-Length': Buffer.byteLength(body) } : {}), ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), headers: res.headers }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const WRITE = { 'X-Gen-Audio-Write': '1', Origin: 'http://127.0.0.1:7124', 'Content-Type': 'application/json' };
const put = (id: string, patch: unknown, headers: http.OutgoingHttpHeaders = WRITE, p = port): Promise<Res> => call('PUT', `/__audio/review/${encodeURIComponent(id)}`, JSON.stringify(patch), headers, p);
const bulk = (ids: string[], patch: unknown): Promise<Res> => call('POST', '/__audio/review/bulk', JSON.stringify({ ids, patch }), WRITE);
const onDisk = (): { format: string; items: Record<string, Record<string, unknown>> } => JSON.parse(readFileSync(reviewFile, 'utf8'));
const LIB = '/__audio/lib/';

describe('audio library: sound files', () => {
  it('serves audio with its content type, Range and HEAD', async () => {
    const path = `${LIB}sfx/${encodeURIComponent('Prepared SFX & Co')}/${encodeURIComponent('laser 01.wav')}`;
    const full = await call('GET', path);
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toBe('audio/wav');
    expect(full.body.equals(WAV)).toBe(true);
    const part = await call('GET', path, undefined, { Range: 'bytes=4-11' });
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 4-11/${WAV.length}`);
    expect(part.body.toString('latin1')).toBe('....WAVE');
    const head = await call('HEAD', path);
    expect(head.status).toBe(200);
    expect(head.headers['content-length']).toBe(String(WAV.length));
    expect((await call('GET', `${LIB}sfx/loop.ogg`)).headers['content-type']).toBe('audio/ogg');
    expect((await call('GET', path, undefined, { Range: 'bytes=9999-' })).status).toBe(416);
  });

  it('refuses a path escape', async () => {
    for (const p of ['../outside/secret.wav', '..%2Foutside%2Fsecret.wav', '%2e%2e/outside/secret.wav', 'sfx/../../outside/secret.wav', '%2Fetc%2Fhosts.wav', '/etc/hosts.wav', 'sfx//loop.ogg', 'escape.wav']) {
      const r = await call('GET', `${LIB}${p}`);
      expect(r.status, p).toBe(403);
      expect(r.body.toString()).not.toContain('SECRET');
    }
  });

  it('serves audio files only', async () => {
    expect((await call('GET', `${LIB}sfx/notes.txt`)).status).toBe(403);
    expect((await call('GET', `${LIB}fake.wav`)).status).toBe(403); // a .wav name that is really a text file inside the root
    expect((await call('GET', `${LIB}sfx`)).status).toBe(403);
    expect((await call('GET', `${LIB}sfx/`)).status).toBe(403);
    expect((await call('GET', `${LIB}sfx/missing.wav`)).status).toBe(404);
  });

  it('is read-only and answers only its own hosts', async () => {
    expect((await call('PUT', `${LIB}sfx/loop.ogg`, 'x', WRITE)).status).toBe(405);
    expect((await call('DELETE', `${LIB}sfx/loop.ogg`)).status).toBe(405);
    expect((await call('GET', `${LIB}sfx/loop.ogg`, undefined, { Host: 'evil.example.com' })).status).toBe(403);
    expect((await call('GET', `${LIB}sfx/loop.ogg`, undefined, { Host: 'devhost.example.ts.net:7101' })).status).toBe(200);
    expect((await call('GET', '/somewhere-else')).status).toBe(418); // not ours: next()
  });
});

describe('audio library: catalogue', () => {
  it('serves the catalogue, gzipped when asked, and 404 with a reason when it is missing', async () => {
    const plain = await call('GET', '/__audio/catalog');
    expect(plain.status).toBe(200);
    expect(JSON.parse(plain.body.toString()).items[0].id).toBe('a');
    const gz = await call('GET', '/__audio/catalog', undefined, { 'Accept-Encoding': 'gzip, br' });
    expect(gz.headers['content-encoding']).toBe('gzip');
    expect(JSON.parse(gunzipSync(gz.body).toString()).items[0].id).toBe('a');
    const missing = await call('GET', '/__audio/catalog?fixture=1');
    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body.toString()).error).toBe('missing');
  });
});

describe('audio library: review store', () => {
  it('returns an empty document while the file does not exist', async () => {
    expect(existsSync(reviewFile)).toBe(false);
    const r = await call('GET', '/__audio/review');
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body.toString())).toEqual({ format: 'gen.audio-review/1', items: {} });
  });

  it('PUT merges fields, null clears', async () => {
    const id = 'kenney-scifi/laserLarge_000';
    expect((await put(id, { rating: 4 })).status).toBe(200);
    expect(onDisk().items[id]).toMatchObject({ rating: 4 });
    expect((await put(id, { favorite: true, note: 'punchy' })).status).toBe(200);
    expect(onDisk().items[id]).toMatchObject({ rating: 4, favorite: true, note: 'punchy' });
    const r = await put(id, { rating: null, note: null });
    expect(r.status).toBe(200);
    const entry = onDisk().items[id]!;
    expect(entry.rating).toBeUndefined();
    expect(entry.note).toBeUndefined();
    expect(entry.favorite).toBe(true);
    expect(typeof entry.updated).toBe('string');
    expect(JSON.parse(r.body.toString()).items[id]).toMatchObject({ favorite: true });
    // clearing the last field removes the entry: the item is back to the catalogue's state
    await put(id, { favorite: false });
    expect(onDisk().items[id]).toBeUndefined();
  });

  it('bulk applies one patch to many items', async () => {
    const ids = ['oga/rifle_001', 'oga/rifle_002', 'voices-2050/WardenVoiceSelect_1'];
    const r = await bulk(ids, { category: 'weapon-gun', subcategory: 'rifle', rating: 2 });
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body.toString()).saved).toBe(3);
    for (const id of ids) expect(onDisk().items[id]).toMatchObject({ category: 'weapon-gun', subcategory: 'rifle', rating: 2 });
    await bulk(ids, { subcategory: null });
    for (const id of ids) expect(onDisk().items[id]!.subcategory).toBeUndefined();
    expect((await call('POST', '/__audio/review/bulk', JSON.stringify({ ids: [], patch: { rating: 1 } }), WRITE)).status).toBe(400);
  });

  it('refuses bad patches and ids', async () => {
    expect((await put('x', { rating: 7 })).status).toBe(422);
    expect((await put('x', { rating: 2.5 })).status).toBe(422);
    expect((await put('x', { stars: 3 })).status).toBe(422);
    expect((await put('x', { category: '../etc' })).status).toBe(422);
    expect((await put('x', {})).status).toBe(422);
    expect((await put('__proto__', { rating: 3 })).status).toBe(400);
    expect((await call('PUT', '/__audio/review/x', 'not json', WRITE)).status).toBe(400);
    expect(onDisk().items.x).toBeUndefined();
    expect(Object.getPrototypeOf(onDisk().items)).toBe(Object.prototype);
  });

  it('refuses writes without the header or from another origin', async () => {
    const id = 'csrf/test';
    expect((await put(id, { rating: 5 }, { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:7124' })).status).toBe(403);
    expect((await put(id, { rating: 5 }, { ...WRITE, Origin: 'https://evil.example.com' })).status).toBe(403);
    const { Origin: _o, ...noOrigin } = WRITE;
    expect((await put(id, { rating: 5 }, noOrigin)).status).toBe(403);
    expect(onDisk().items[id]).toBeUndefined();
  });

  it('serialises concurrent writes, so none is lost', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `burst/item_${i}`);
    const results = await Promise.all(ids.map((id, i) => put(id, { rating: (i % 5) + 1 })));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const items = onDisk().items;
    for (const [i, id] of ids.entries()) expect(items[id]?.rating, id).toBe((i % 5) + 1);
  });

  it('replaces the file atomically and keeps the previous version', async () => {
    const before = readFileSync(reviewFile, 'utf8');
    await put('atomic/one', { rating: 3 });
    const dir = join(root, 'state', 'nested');
    const names = readdirSync(dir);
    expect(names.filter((n) => n.endsWith('.tmp'))).toEqual([]);
    expect(readFileSync(`${reviewFile}.prev`, 'utf8')).toBe(before);
    expect(onDisk().format).toBe('gen.audio-review/1');
  });

  it('never overwrites a file that is not a review document', async () => {
    const dir = mkdtempSync(join(root, 'corrupt-'));
    const file = join(dir, 'audio-review.json');
    writeFileSync(file, '{"format": "gen.audio-review/1", "items": {');
    const p = await serve({ library: lib, catalog: join(root, 'catalog.json'), fixture: '', requests: '', requestsFixture: '', review: file, reviewError: null, extraHosts: [] });
    expect((await put('a', { rating: 1 }, WRITE, p)).status).toBe(409);
    expect((await call('GET', '/__audio/review', undefined, {}, p)).status).toBe(409);
    expect(readFileSync(file, 'utf8')).toBe('{"format": "gen.audio-review/1", "items": {');
  });
});

describe('audio library: configuration', () => {
  it('turns writes off for a review file inside the repo or the install', async () => {
    const repo = join(root, 'repo');
    const install = join(root, 'install');
    mkdirSync(repo);
    mkdirSync(install);
    const inRepo = audioLibraryConfig({ HOME: root, GEN_AUDIO_REVIEW: join(repo, 'state', 'review.json') }, repo);
    expect(inRepo.reviewError).toMatch(/inside the repo/);
    const inInstall = audioLibraryConfig({ HOME: root, GEN_ZH_DATA: install, GEN_AUDIO_REVIEW: join(install, 'review.json') }, repo);
    expect(inInstall.reviewError).toMatch(/GEN_ZH_DATA/);
    const ok = audioLibraryConfig({ HOME: root, GEN_AUDIO_LIBRARY: lib }, repo);
    expect(ok.reviewError).toBeNull();
    expect(ok.review).toBe(join(root, 'Library', 'Application Support', 'generals-engine', 'audio-review.json'));
    expect(ok.library).toBe(lib);
    expect(ok.catalog).toBe(join(repo, 'content', 'audio-library', 'catalog.json'));

    const p = await serve(inRepo);
    expect((await put('a', { rating: 1 }, WRITE, p)).status).toBe(503);
    expect(existsSync(join(repo, 'state'))).toBe(false);
  });
});

describe('audio library: review requests', () => {
  const body = (r: Res): unknown => JSON.parse(r.body.toString());

  it('serves the requests file as written', async () => {
    const res = await call('GET', '/__audio/requests');
    expect(res.status).toBe(200);
    expect(body(res)).toEqual(REQUESTS_DOC);
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });

  it('answers an empty document while the file does not exist', async () => {
    const p = await serve({ library: lib, catalog: join(root, 'catalog.json'), fixture: '', requests: join(root, 'no', 'such', 'requests.json'), requestsFixture: '', review: reviewFile, reviewError: null, extraHosts: [] });
    const res = await call('GET', '/__audio/requests', undefined, {}, p);
    expect(res.status).toBe(200);
    expect(body(res)).toEqual({ format: 'gen.audio-review-requests/1', groups: [] });
  });

  it('serves the synthetic requests for ?fixture=1, and 404 when that fixture is missing', async () => {
    const res = await call('GET', '/__audio/requests?fixture=1');
    expect(body(res)).toEqual(FIXTURE_REQUESTS);
    const p = await serve({ library: lib, catalog: join(root, 'catalog.json'), fixture: '', requests: '', requestsFixture: join(root, 'nope.json'), review: reviewFile, reviewError: null, extraHosts: [] });
    expect((await call('GET', '/__audio/requests?fixture=1', undefined, {}, p)).status).toBe(404);
  });

  it('refuses a file that is not a requests document instead of passing it on', async () => {
    const dir = mkdtempSync(join(root, 'badreq-'));
    const mk = async (name: string, text: string): Promise<Res> => {
      const file = join(dir, name);
      writeFileSync(file, text);
      const p = await serve({ library: lib, catalog: join(root, 'catalog.json'), fixture: '', requests: file, requestsFixture: '', review: reviewFile, reviewError: null, extraHosts: [] });
      return call('GET', '/__audio/requests', undefined, {}, p);
    };
    expect((await mk('broken.json', '{"groups": [')).status).toBe(409);
    expect((await mk('array.json', '[1, 2]')).status).toBe(409);
    expect((await mk('null.json', 'null')).status).toBe(409);
  });

  it('has no write endpoint: the file is read-only for the page', async () => {
    const file = join(root, 'review-requests.json');
    const before = readFileSync(file, 'utf8');
    for (const method of ['PUT', 'POST', 'DELETE']) {
      const res = await call(method, '/__audio/requests', JSON.stringify({ groups: [] }), WRITE);
      expect(res.status, method).toBe(405);
    }
    expect((await call('PUT', '/__audio/requests/x', '{}', WRITE)).status).toBe(404);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('reports the requests file in /__audio/status', async () => {
    const st = body(await call('GET', '/__audio/status')) as { requests: { path: string; exists: boolean } };
    expect(st.requests).toEqual({ path: join(root, 'review-requests.json'), exists: true });
  });

  it('reads GEN_AUDIO_REQUESTS and defaults to the committed file', () => {
    const repo = join(root, 'repo2');
    expect(audioLibraryConfig({ HOME: root }, repo).requests).toBe(join(repo, 'content', 'audio-library', 'review-requests.json'));
    expect(audioLibraryConfig({ HOME: root, GEN_AUDIO_REQUESTS: join(root, 'mine.json') }, repo).requests).toBe(join(root, 'mine.json'));
    expect(audioLibraryConfig({ HOME: root }, repo).requestsFixture).toBe(join(repo, 'apps', 'viewer', 'tests', 'fixtures', 'audio-review-requests.json'));
  });
});
