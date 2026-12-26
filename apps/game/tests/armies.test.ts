// The armies of a match (content/armies.ts, coreDownload.ts): what an army is, that it is fetched ahead of the rest, and what is kept when there is no room for everything.
import { describe, expect, it, vi } from 'vitest';
import { ContentDownloader } from '@threat-command/client/content/download';
import type { FetchLike } from '@threat-command/client/content/download';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { RulesGraph } from '../src/content/armies';
import { armyPlanner, BRAVE_REPORTED_QUOTA, CORE_SPARE_BYTES, CoreFeed, coreFiles, coreLine, MATCH_WORDS, releaseFiles, ROOM_WORDS, runCoreDownload } from '../src/content/coreDownload';
import type { ArtOf, CoreRules, CoreState, Wanted } from '../src/content/coreDownload';
import { fakeServer, sha, enc } from '../../../packages/client/tests/helpers/contentRelease';
import type { ReleaseSpec } from '../../../packages/client/tests/helpers/contentRelease';

const rules: CoreRules = {
  factions: ['A', 'B', 'C'].map((x) => ({ id: x, playable: true, startingBuilding: `hq${x}`, startingUnits: [`builder${x}`], powers: `powers${x}` })),
  objects: [
    ...['A', 'B', 'C'].flatMap((x) => [
      { id: `hq${x}`, faction: x, commandSet: null },
      { id: `builder${x}`, faction: x, commandSet: `set${x}` },
      { id: `factory${x}`, faction: x, commandSet: `make${x}`, cost: { money: 500 } },
      { id: `tank${x}`, faction: x, commandSet: null, cost: { money: 900 }, components: [{ weapon: `gun${x}` }] },
      { id: `shell${x}`, faction: null, commandSet: null },
      { id: `plane${x}`, faction: x, commandSet: null },
    ]),
    { id: 'dock', faction: 'Neutral', commandSet: null },
  ],
  commandSets: ['A', 'B', 'C'].flatMap((x) => [{ id: `set${x}`, slots: [{ command: `build${x}` }] }, { id: `make${x}`, slots: [{ command: `train${x}` }] }, { id: `powers${x}`, slots: [{ command: `call${x}` }] }]),
  commands: ['A', 'B', 'C'].flatMap((x) => [
    { id: `build${x}`, action: 'dozerConstruct', object: `factory${x}` },
    { id: `train${x}`, action: 'unitBuild', object: `tank${x}` },
    { id: `call${x}`, action: 'specialPower', object: null, spawns: `plane${x}` },
  ]),
  more: [['A', 'B', 'C'].map((x) => ({ id: `gun${x}`, projectile: `shell${x}` }))],
};

const TEMPLATES = [...['A', 'B', 'C'].flatMap((x) => [`hq${x}`, `builder${x}`, `factory${x}`, `tank${x}`, `shell${x}`, `plane${x}`, `wreck${x}`]), 'dock', 'u.prop.Barn', 'u.prop.BarnWreck', 'u.prop.Tree'];
const body = (n: string): string => `model-${n}-`.padEnd(100, '.');
const hashOf = (n: string): string => sha(enc(body(n)));
const nameOf = new Map([...TEMPLATES, 'sound'].map((n) => [hashOf(n), n]));
/** A tank's wreck is its own art group here, named by the bindings. */
const artOf = (t: string): ArtOf | undefined => (t.startsWith('tank') ? { art: t, wreck: `wreck${t.slice(-1)}` } : t.startsWith('u.') ? undefined : { art: t });

function release(): ReleaseSpec {
  return {
    version: '1',
    files: Object.fromEntries([...TEMPLATES, 'sound'].map((n) => [`p:${n}.glb`, body(n)])),
    units: Object.fromEntries(TEMPLATES.map((n) => [n, { pack: 'p', group: `unit:${n}` }])),
    groups: { ...Object.fromEntries(TEMPLATES.map((n) => [`unit:${n}`, { kind: 'unit', files: [`p:${n}.glb`] }])), 'audio:t': { kind: 'audio', files: ['p:sound.glb'] } },
  } as ReleaseSpec;
}

function keptStore(): MemoryContentStore {
  const s = new MemoryContentStore();
  Object.defineProperty(s, 'kind', { value: 'opfs' });
  return s;
}

const quick = (): Promise<void> => new Promise((r) => setTimeout(r, 2));
const armyNames = (x: string): string[] => [`hq${x}`, `builder${x}`, `factory${x}`, `tank${x}`, `wreck${x}`, `shell${x}`, `plane${x}`];

async function setup(store: MemoryContentStore, onAsk?: (name: string, feed: CoreFeed) => void) {
  const srv = fakeServer();
  srv.publish(release());
  const asked: string[] = [];
  const feed = new CoreFeed();
  const fetch: FetchLike = async (url, init) => {
    if (url.includes('/c/')) { const n = nameOf.get(url.slice(url.lastIndexOf('/') + 1)) as string; asked.push(n); onAsk?.(n, feed); }
    return srv.fetch(url, init);
  };
  const downloader = await ContentDownloader.open({ baseUrl: 'http://game.test/__gen/content/', store, game: 't', origin: 'http://game.test', fetch });
  const files = coreFiles(downloader, rules, (t) => artOf(t)?.art, 0);
  const options = { downloader, store, files, rest: releaseFiles(downloader, files), armies: armyPlanner(downloader, rules, artOf), feed, wait: quick };
  const states: CoreState[] = [];
  feed.subscribe((s) => states.push(s));
  return { asked, feed, options, downloader, states };
}

describe('an army', () => {
  it('is everything its start objects can lead to, soonest first: builds, weapons, then what only its powers call', () => {
    const graph = new RulesGraph({ factions: rules.factions, objects: rules.objects, tables: [rules.commandSets, rules.commands, ...(rules.more ?? [])] });
    const army = graph.army('A').map((s) => s.template);
    expect(army).toEqual(['builderA', 'hqA', 'factoryA', 'tankA', 'shellA', 'planeA']);
  });
});

describe('the armies in play', () => {
  it('are fetched whole, with their wrecks, sounds and the map, ahead of everything else', async () => {
    const s = await setup(keptStore());
    s.feed.want(['B', 'C'], ['dock', 'u.prop.Barn']);
    expect(await runCoreDownload(s.options)).toBe('done');
    const match = [...armyNames('B'), ...armyNames('C'), 'sound', 'dock', 'u.prop.Barn', 'u.prop.BarnWreck'];
    const lastOfMatch = Math.max(...match.map((n) => s.asked.indexOf(n)));
    expect(match.every((n) => s.asked.includes(n))).toBe(true);
    // ahead of the match's files there is only every faction's start and the common map objects
    expect(s.asked.slice(0, lastOfMatch + 1).filter((n) => !match.includes(n)).sort()).toEqual(['builderA', 'hqA']);
    expect(s.asked.indexOf('factoryB')).toBeLessThan(s.asked.indexOf('planeC'));
    expect(s.asked).toHaveLength(nameOf.size);
    expect(coreLine(s.states.find((x) => x.status === 'running') as CoreState)?.text).toBe(MATCH_WORDS);
  });

  it('jump the queue when they are picked while the download runs', async () => {
    const s = await setup(keptStore(), (_n, feed) => { if (s.asked.length === 8) feed.want(['C']); });
    await runCoreDownload(s.options);
    // the ones already on their way land first; then all of C, before anything else of A or B
    const after = s.asked.slice(8);
    const left = armyNames('C').filter((n) => after.includes(n));
    expect(left.length).toBeGreaterThan(0);
    expect(after.slice(0, left.length + 5).filter((n) => left.includes(n)).sort()).toEqual([...left].sort());
  });

  it('are what is kept, whole, when there is no room for everything', async () => {
    const store = keptStore();
    const s = await setup(store);
    s.feed.want(['C'], []);
    // the three starts' pairs, C's other five files and the sound, and not one more army
    const room = 100 * (4 + 5 + 1) + 450;
    const storage = { estimate: async () => ({ usage: 0, quota: CORE_SPARE_BYTES + room }), persisted: async () => true, persist: async () => true };
    expect(await runCoreDownload({ ...s.options, storage })).toBe('done');
    for (const n of [...armyNames('C'), 'sound']) expect(s.asked).toContain(n);
    for (const x of ['A', 'B']) expect(s.asked).not.toContain(`tank${x}`);
    expect(s.asked).not.toContain('u.prop.Tree');
    expect(coreLine(s.states.find((x) => x.status === 'running') as CoreState)?.text).toBe(ROOM_WORDS);
  });

  it('do not give way to the figure Brave reports for its quota, which it does not enforce', async () => {
    const storage = { estimate: async () => ({ usage: BRAVE_REPORTED_QUOTA - CORE_SPARE_BYTES - 100, quota: BRAVE_REPORTED_QUOTA }), persisted: async () => true, persist: async () => true };
    const brave = await setup(keptStore());
    expect(await runCoreDownload({ ...brave.options, storage, brave: true })).toBe('done');
    expect(brave.asked).toHaveLength(nameOf.size);
    const other = await setup(keptStore());
    await runCoreDownload({ ...other.options, storage, brave: false });
    expect(other.asked.length).toBeLessThan(nameOf.size);
  });

  it('take the place of another army when the store is already full', async () => {
    const store = keptStore();
    const quota = CORE_SPARE_BYTES + 100 * 16;
    const usage = async (): Promise<number> => { let n = 0; for (const e of await store.list('content')) if (/^[0-9a-f]{64}$/.test(e.name)) n += 100; return n; };
    const storage = { estimate: async () => ({ usage: await usage(), quota }), persisted: async () => true, persist: async () => true };
    const first = await setup(store);
    first.feed.want(['A'], []);
    await runCoreDownload({ ...first.options, storage });
    const second = await setup(store);
    second.feed.want(['B'], []);
    await runCoreDownload({ ...second.options, storage });
    for (const n of armyNames('B')) expect(await second.downloader.has(hashOf(n))).toBe(true);
    expect(await usage()).toBeLessThanOrEqual(100 * 16);
  });
});

describe('a file of an army that fails', () => {
  it('is asked for again soon, not after the whole release', async () => {
    let failures = 2; // both of the downloader's attempts
    const s = await setup(keptStore(), (n) => { if (n === 'tankC' && failures > 0) { failures--; throw new TypeError('Failed to fetch'); } });
    s.feed.want(['C'], []);
    expect(await runCoreDownload(s.options)).toBe('done');
    const again = s.asked.lastIndexOf('tankC');
    expect(s.asked.indexOf('tankC')).toBeLessThan(again);
    expect(again).toBeLessThan(s.asked.indexOf('tankA'));
    expect(again).toBeLessThan(s.asked.indexOf('u.prop.Tree'));
  });
});

describe('no room for an army', () => {
  it('removes nothing when removing would not make it fit', async () => {
    const store = keptStore();
    for (const n of ['u.prop.Tree', 'planeA']) await store.write(`content/${hashOf(n)}`, enc(body(n)));
    const s = await setup(store);
    s.feed.want(['B'], []);
    const storage = { estimate: async () => ({ usage: 200, quota: CORE_SPARE_BYTES + 200 }), persisted: async () => true, persist: async () => true };
    await runCoreDownload({ ...s.options, storage });
    for (const n of ['u.prop.Tree', 'planeA']) expect(await store.size(`content/${hashOf(n)}`), n).toBe(100);
  });
});

describe('the feed', () => {
  it('says so only when what is wanted changes, and keeps the map until another is named', () => {
    const feed = new CoreFeed();
    const heard = vi.fn<() => void>();
    feed.onWant(heard);
    feed.want(['A'], ['dock']);
    feed.want(['A']);
    expect(heard).toHaveBeenCalledOnce();
    expect(feed.wanted).toEqual<Wanted>({ factions: ['A'], mapTemplates: ['dock'] });
  });
});
