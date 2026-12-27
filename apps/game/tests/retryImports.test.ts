// A chunk whose download failed is refused for the life of the page (the browser remembers the failed import), so a connection cut during a load could not be tried
// again without a reload. The build sends every chunk import through a retry (retry-imports.ts); here it runs against a loader that remembers failures as Chromium does.
import { describe, expect, it } from 'vitest';
import { RETRY_IMPORT_SOURCE, withRetriedImports } from '../retry-imports';

type Load = (url: string) => Promise<unknown>;
type Retry = (path: string, base: string) => Promise<unknown>;
const make = new Function(`return (${RETRY_IMPORT_SOURCE})`)() as (load: Load, wait: (ms: number) => Promise<void>) => Retry;

const BASE = 'https://game.test/assets/app.js';
const URL_ = 'https://game.test/assets/pbr.js';

/** A browser over a connection that is down until `online` is set: a URL that failed once stays refused. */
function browser() {
  const net = { online: false, requests: [] as string[], waits: [] as number[], onWait: (): void => undefined };
  const refused = new Set<string>();
  const load: Load = async (url) => {
    if (refused.has(url)) throw new TypeError(`Failed to fetch dynamically imported module: ${url}`);
    net.requests.push(url);
    if (!net.online) { refused.add(url); throw new TypeError(`Failed to fetch dynamically imported module: ${url}`); }
    return { from: url };
  };
  const retry = make(load, async (ms) => { net.waits.push(ms); net.onWait(); });
  return { net, retry };
}

describe('an import cut off by the connection', () => {
  it('carries on by itself when the connection returns within the pauses', async () => {
    const { net, retry } = browser();
    net.onWait = () => { if (net.waits.reduce((a, b) => a + b, 0) >= 9_000) net.online = true; }; // a 9 s cut
    await expect(retry('./pbr.js', BASE)).resolves.toEqual({ from: expect.stringContaining('pbr.js?retry=') });
  });

  it('fails when the cut outlasts them, and the next ask works; the module is then loaded once', async () => {
    const { net, retry } = browser();
    await expect(retry('./pbr.js', BASE)).rejects.toThrow('dynamically imported module');
    net.online = true;
    const first = await retry('./pbr.js', BASE);
    const asked = net.requests.length;
    await expect(retry('./pbr.js', BASE)).resolves.toEqual(first);
    expect(net.requests.slice(asked).every((u) => u === (first as { from: string }).from)).toBe(true);
  });

  it('asks only for the plain URL while nothing fails', async () => {
    const { net, retry } = browser();
    net.online = true;
    await retry('./pbr.js', BASE);
    expect(net.requests).toEqual([URL_]);
    expect(net.waits).toEqual([]);
  });

  it('does not retry a module that throws as it runs', async () => {
    let calls = 0;
    const retry = make(async () => { calls++; throw new ReferenceError('boom'); }, async () => undefined);
    await expect(retry('./pbr.js', BASE)).rejects.toThrow('boom');
    expect(calls).toBe(1);
  });
});

describe('the rewrite of a built chunk', () => {
  it('sends chunk imports through the retry without moving a column, and leaves other calls', () => {
    const code = 'const a=()=>import(`./pbr-AbC1.js`),b=x.import(`./no.js`),c=import(url);\n//# sourceMappingURL=a.js.map';
    const out = withRetriedImports(code)!;
    expect(out.split('\n')[0]).toBe('const a=()=>__tcI_(`./pbr-AbC1.js`),b=x.import(`./no.js`),c=import(url);');
    expect(out.endsWith('//# sourceMappingURL=a.js.map')).toBe(true);
    expect(out).toContain('function __tcI_(p)');
    expect(withRetriedImports('import{a}from"./b.js";')).toBeNull();
  });
});
