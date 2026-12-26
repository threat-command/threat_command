// The speed test's upload (src/speedtest/send.ts): sent, limited (kept in the outbox), refused, a build with no upload settings, and a public build (never sent).
import { MemoryOutboxStore, Outbox } from '@report-intake/reporter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SpeedTestResults } from '../src/speedtest/plan';
import { sendResults } from '../src/speedtest/send';

const results: SpeedTestResults = {
  agentCheck: true, build: 't', gpu: 'g', browser: 'b', os: 'o', window: { width: 1, height: 1 }, screen: { width: 1, height: 1 }, devicePixelRatio: 1, fullScreen: true, refreshHz: 60,
  render: { width: 1, height: 1 }, quality: { name: 'full', renderScale: 1, samples: 1, shadows: true, contactShading: true }, cases: [], warnings: [],
};
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Retry-After': '3600' } }));
// a throwaway key pair's public half and a made-up signing key
const settings = { endpoint: 'https://box.invalid/v1/reports', publicKey: btoa(String.fromCharCode(9, ...new Array<number>(31).fill(0))), keyId: 1, signingKey: 'ab'.repeat(32) };

afterEach(() => { vi.unstubAllGlobals(); });

describe('sending the speed test results', () => {
  it('gives the report ID the box answered with', async () => {
    vi.stubGlobal('__GEN_REPORT__', settings);
    const fetch = answer(201, { id: 'r-1' });
    expect(await sendResults(results, { fetch })).toEqual({ kind: 'sent', id: 'r-1' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps a limited upload in the outbox', async () => {
    vi.stubGlobal('__GEN_REPORT__', settings);
    const store = new MemoryOutboxStore();
    expect(await sendResults(results, { fetch: answer(429, { error: 'rate_limited' }), outbox: new Outbox(store) })).toEqual({ kind: 'queued' });
    expect(await store.meta()).toHaveLength(1);
  });

  it('says so when the box refuses it, or the build cannot send', async () => {
    vi.stubGlobal('__GEN_REPORT__', settings);
    expect(await sendResults(results, { fetch: answer(400, {}) })).toEqual({ kind: 'failed' });
    vi.stubGlobal('__GEN_REPORT__', null);
    const fetch = answer(201, { id: 'r-2' });
    expect(await sendResults(results, { fetch })).toEqual({ kind: 'failed' });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('the speed test in a public build', () => {
  it('uploads and queues nothing, and does not say the results were sent', async () => {
    vi.stubGlobal('__GEN_SERVER_INSTALL__', false); // what vite.config.ts bakes into a build without GEN_PRIVATE_BUILD=1
    vi.stubGlobal('__GEN_REPORT__', settings);
    vi.resetModules();
    try {
      const send = await import('../src/speedtest/send');
      const fetch = answer(429, { error: 'rate_limited' });
      const store = new MemoryOutboxStore();
      const sent = await send.sendResults(results, { fetch, outbox: new Outbox(store) });
      expect(sent).toEqual({ kind: 'off' });
      expect(fetch).not.toHaveBeenCalled();
      expect(await store.meta()).toHaveLength(0);
      const said = 'These results have not been sent anywhere. Press "Copy results" if you want to share them.';
      expect(send.statusText(null)).toBe(said);
      expect(send.statusText(sent)).toBe(said);
    } finally {
      vi.resetModules();
    }
  });
});
