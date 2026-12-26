// The order art arrives in during a match. A slow line is modelled by a server that answers one request at a time, when the test says so.
import { describe, expect, it, vi } from 'vitest';
import { ContentDownloader, PRIORITY, UNSEEN_SLOTS } from '../../src/content/download';
import type { FetchLike } from '../../src/content/download';
import { MemoryContentStore } from '../../src/store/contentStore';
import { enc, fakeServer, sha } from '../helpers/contentRelease';
import type { ReleaseSpec } from '../helpers/contentRelease';

const BASE = 'http://game.test/__gen/content/';
const names = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'tank', 'near'];
const release: ReleaseSpec = {
  version: '1',
  files: Object.fromEntries(names.map((n) => [`p:${n}.glb`, `model-${n}`])),
  groups: Object.fromEntries(names.map((n) => [`unit:${n}`, { kind: 'unit' as const, files: [`p:${n}.glb`] }])),
};
const hashOf = (n: string): string => sha(enc(`model-${n}`));
const nameOf = new Map(names.map((n) => [hashOf(n), n]));

async function slowLine() {
  const srv = fakeServer();
  srv.publish(release);
  const asked: string[] = [];
  const held: (() => void)[] = [];
  const fetch: FetchLike = async (url, init) => {
    const name = nameOf.get(url.slice(`${BASE}c/`.length));
    if (name !== undefined) { asked.push(name); await new Promise<void>((r) => held.push(r)); }
    return srv.fetch(url, init);
  };
  const dl = await ContentDownloader.open({ baseUrl: BASE, store: new MemoryContentStore(), game: 'test', origin: 'http://game.test', fetch });
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 5));
  /** The oldest request is answered. */
  // the hash check of a file runs off the main thread and takes as long as the machine is busy: wait for the file, not for a time
  const answer = async (): Promise<void> => {
    const done = dl.requests.length;
    const release = held.shift();
    if (release === undefined) throw new Error("nothing is being asked for");
    release();
    await vi.waitFor(() => expect(dl.requests.length).toBe(done + 1), { timeout: 20_000 });
    await settle();
  };
  const want = (n: string, priority: typeof PRIORITY[keyof typeof PRIORITY]): void => { void dl.ensureGroup(`unit:${n}`, priority); };
  return { dl, asked, answer, settle, want };
}

describe('downloader: art of what the player sees comes first', () => {
  it('hidden art takes few slots, so the player\'s own unit asked for after it is requested at once', async () => {
    const line = await slowLine();
    for (const n of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']) line.want(n, PRIORITY.unseen);
    await line.settle();
    expect(line.asked).toEqual(['e1', 'e2', 'e3']);
    expect(UNSEEN_SLOTS).toBe(3);
    line.want('tank', PRIORITY.own);
    await line.settle();
    expect(line.asked).toEqual(['e1', 'e2', 'e3', 'tank']);
    await line.answer(); // e1: nothing hidden starts while the tank is still on its way
    expect(line.asked).toEqual(['e1', 'e2', 'e3', 'tank']);
    await line.answer();
    await line.answer();
    await line.answer(); // the tank
    expect(line.asked.slice(4)).toEqual(['e4', 'e5', 'e6']);
  });

  it('a queued file moves up when it comes into view and drops back when it leaves', async () => {
    const line = await slowLine();
    Object.assign(line.dl, { concurrency: 1 });
    for (const n of ['e1', 'e2', 'e3', 'e4']) line.want(n, PRIORITY.unseen);
    await line.settle();
    line.dl.demand(new Map([['unit:e3', PRIORITY.inView]]));
    line.dl.demand(new Map([['unit:e4', PRIORITY.inView]])); // e3 has left the screen again
    await line.answer();
    await line.answer();
    await line.answer();
    expect(line.asked).toEqual(['e1', 'e4', 'e2', 'e3']);
  });

  it('demand asks for nothing by itself', async () => {
    const line = await slowLine();
    line.dl.demand(new Map([['unit:near', PRIORITY.own]]));
    await line.settle();
    expect(line.asked).toEqual([]);
  });

  it('own units go ahead of a build button\'s unit, which goes ahead of the load screen\'s leftovers', async () => {
    const line = await slowLine();
    const dl = line.dl;
    Object.assign(dl, { concurrency: 1 });
    line.want('e1', PRIORITY.needed);
    await line.settle();
    line.want('e2', PRIORITY.needed);
    line.want('near', PRIORITY.interactive);
    line.want('tank', PRIORITY.unseen);
    dl.demand(new Map([['unit:tank', PRIORITY.own]]));
    await line.settle();
    for (let i = 0; i < 4; i++) await line.answer();
    expect(line.asked).toEqual(['e1', 'tank', 'near', 'e2']);
  });
});
