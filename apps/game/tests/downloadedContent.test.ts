// DS-3: the 2050 game reads its art through a ContentSource that is the downloader: a unit's files arrive when the unit is first asked for, the build-button prefetch starts them
// earlier, and nothing of any other unit is fetched.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContentDownloader, PRIORITY } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { DownloadedContentSource } from '../src/data/downloadedContent';
import { prefetchArtFor } from '../src/games/altSkins';
import type { AltSkins } from '../src/games/altSkins';
import { enc, fakeServer, sha } from '../../../packages/client/tests/helpers/contentRelease';
import type { ReleaseSpec } from '../../../packages/client/tests/helpers/contentRelease';

const LAYOUT = { rules: 'u2050-rules', maps: 'u2050-maps', skin: 'u2050-argent' };
const BASE = 'http://game.test/__gen/content/';

const vs = (id: string, model: string): string => JSON.stringify({
  schema: 'gen.visual-states/0', id, warnings: [],
  parts: [{ key: 'body', renderer: 'model', attachTo: null, teamColor: true, ignoreConditions: [], defaultState: 0, transitions: [],
    states: [{ conditions: [[]], model, animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1], hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [] }] }],
});

function release(): ReleaseSpec {
  const files: Record<string, string> = {
    'u2050-argent:pack.json': '{"schema":"gen.pack/0","id":"u2050.argent","kind":"unit","version":"1","dependencies":[],"generator":{"name":"t","version":"1"}}',
    'u2050-argent:bindings.json': JSON.stringify({ schema: 'gen.skin-bindings/0', bindings: { 'u2050.A': { visualStates: 'visual-states/u2050.A.json' }, 'u2050.B': { visualStates: 'visual-states/u2050.B.json' } } }),
    'u2050-argent:visual-states/u2050.A.json': vs('u2050.A', 'models/a_lod1.glb'),
    'u2050-argent:models/a_lod1.glb': 'glb-a'.repeat(50),
    'u2050-argent:textures/a_team.png': 'mask-a',
    'u2050-argent:visual-states/u2050.B.json': vs('u2050.B', 'models/b_lod1.glb'),
    'u2050-argent:models/b_lod1.glb': 'glb-b'.repeat(50),
    'u2050-audio:audio/events.json': JSON.stringify({ schema: 'gen.audio/0', events: [] }),
    'u2050-audio:audio/voice/x.ogg': 'ogg',
  };
  return {
    version: '1', files,
    groups: {
      core: { kind: 'core', files: ['u2050-argent:pack.json', 'u2050-argent:bindings.json'] },
      'unit:u2050.A': { kind: 'unit', files: ['u2050-argent:visual-states/u2050.A.json', 'u2050-argent:models/a_lod1.glb', 'u2050-argent:textures/a_team.png'] },
      'unit:u2050.B': { kind: 'unit', files: ['u2050-argent:visual-states/u2050.B.json', 'u2050-argent:models/b_lod1.glb'] },
      'audio:u2050': { kind: 'audio', files: ['u2050-audio:audio/events.json', 'u2050-audio:audio/voice/x.ogg'] },
    },
    units: { 'u2050.A': { pack: 'u2050-argent', group: 'unit:u2050.A' }, 'u2050.B': { pack: 'u2050-argent', group: 'unit:u2050.B' } },
  };
}

async function source(srv = fakeServer()): Promise<{ src: DownloadedContentSource; srv: ReturnType<typeof fakeServer>; dl: ContentDownloader; store: MemoryContentStore }> {
  srv.publish(release());
  const store = new MemoryContentStore();
  const dl = await ContentDownloader.open({ baseUrl: BASE, store, game: 'test', origin: 'http://game.test', fetch: srv.fetch });
  return { src: new DownloadedContentSource('2050 (test)', LAYOUT, dl), srv, dl, store };
}

describe('DownloadedContentSource', () => {
  it('loadUnit returns the unit\'s visual states and a pack that reads its files, having fetched that unit only', async () => {
    const { src, srv } = await source();
    const unit = await src.loadUnit('u2050.A');
    expect(unit.id).toBe('u2050.A');
    expect(unit.visualStates.parts[0]?.states[0]?.model).toBe('models/a_lod1.glb');
    // the shipped v0 documents carry no shadow; 2050 art casts the sun's shadow (2050 look pass)
    expect(unit.visualStates.shadow.type).toBe('volume');
    expect(new TextDecoder().decode(await unit.pack.read('textures/a_team.png'))).toBe('mask-a');
    expect(await unit.pack.has('models/a_lod1.glb')).toBe(true);
    expect(await unit.pack.has('models/none.glb')).toBe(false);
    const asked = new Set(srv.blobRequests().map((u) => u.slice(BASE.length + 2)));
    expect(asked.has(sha(enc('glb-a'.repeat(50))))).toBe(true);
    expect(asked.has(sha(enc('glb-b'.repeat(50))))).toBe(false); // the other unit is not needed, so it is not fetched
    expect(asked.size).toBe(5); // core 2 + the unit's 3
  });

  it('a unit the release has no art for rejects, so the page keeps its stand-in', async () => {
    const { src } = await source();
    await expect(src.loadUnit('u2050.Nope')).rejects.toThrow(/no art for u2050.Nope/);
  });

  it('the build-button prefetch fetches the unit at interactive priority and loadUnit then costs nothing more', async () => {
    const { src, srv, dl } = await source();
    await src.prefetchUnit('u2050.B');
    const after = srv.blobRequests().length;
    expect(dl.requests.filter((r) => r.priority === PRIORITY.interactive).length).toBe(2);
    await src.loadUnit('u2050.B');
    expect(srv.blobRequests().length).toBe(after + 2); // only the two core files loadUnit needs for the bindings
  });

  it('streamUnits fetches the rest of a roster at background priority', async () => {
    const { src, dl } = await source();
    await src.streamUnits(['u2050.A', 'u2050.B']);
    expect(dl.requests.every((r) => r.priority === PRIORITY.background)).toBe(true);
    expect(dl.requests.length).toBe(5);
  });

  it('the ruleset and maps read as packs read: a missing pack is a clear error, not a hang', async () => {
    const { src } = await source();
    await expect(src.buildRules()).rejects.toThrow(/no objects.json|not found/);
  });

  it('sounds come through the same index', async () => {
    const { src } = await source();
    expect((await src.audioCatalog())?.schema).toBe('gen.audio/0');
    expect(new TextDecoder().decode((await src.audioSample('audio/voice/x.ogg')) ?? new Uint8Array())).toBe('ogg');
    expect(await src.audioSample('audio/voice/none.ogg')).toBeNull();
  });
});

describe('the build button starts the download', () => {
  const alt = (calls: string[]): AltSkins => ({ label: 't', alias: { 'fx.Tank': 'u2050.A' }, load: () => Promise.reject(new Error('unused')), prefetch: (id) => { calls.push(id); } });

  it('a button for a template that wears a unit prefetches that unit, once per press', () => {
    const calls: string[] = [];
    prefetchArtFor(alt(calls), 'fx.Tank');
    expect(calls).toEqual(['u2050.A']);
  });

  it('nothing happens without alternative art, for a template with no unit, or for art that is all in the bundle', () => {
    const calls: string[] = [];
    prefetchArtFor(null, 'fx.Tank');
    prefetchArtFor(alt(calls), 'fx.Dozer');
    prefetchArtFor({ label: 'b', alias: { 'fx.Tank': 'u2050.A' }, load: () => Promise.reject(new Error('unused')) }, 'fx.Tank');
    expect(calls).toEqual([]);
  });

  it('the App\'s train button calls it before the command goes out', () => {
    const src = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/case 'train': this\.prefetchArt\(click\.template\); this\.client\.command/);
    expect(src).toMatch(/private prefetchArt\(template: string\): void \{\s*prefetchArtFor\(this\.altSkins, template\);/);
  });
});

describe("the load screen's megabytes", () => {
  it('reports the bytes and the count of the files still on their way, and none when they are all stored', async () => {
    const { src } = await source();
    const seen: ({ done: number; total: number; files: { done: number; total: number } } | undefined)[] = [];
    await src.preloadUnits(['u2050.A'], (_f, w) => seen.push(w));
    const waiting = seen.filter((w) => w !== undefined);
    expect(waiting[0]?.done).toBe(0);
    expect(waiting[0]?.total).toBeGreaterThan(0);
    expect(waiting.length).toBeGreaterThan(1);
    expect(waiting[0]?.files.done).toBe(0);
    expect(waiting.at(-1)?.files.done).toBeGreaterThan(0);
    expect(waiting.at(-1)?.files.total).toBe(waiting[0]?.files.total);
    expect(seen.at(-1)).toBeUndefined();
    const warm: unknown[] = [];
    await src.preloadUnits(['u2050.A'], (_f, w) => warm.push(w));
    expect(warm.every((w) => w === undefined)).toBe(true);
  });
});
