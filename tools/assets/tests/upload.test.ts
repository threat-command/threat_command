// The SigV4 signer against the S3 documentation's signed GET example, and the upload's request shape and refusals against a mock fetch.
// The upload is NOT tested against Cloudflare R2 (no credentials here); the mock only shows what it sends.
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAssetRelease } from '../pack';
import { signV4 } from '../sigv4';
import { r2Credentials, uploadRelease } from '../upload';
import { ReleaseError } from '../fetch';
import { GATE, sha, writeSyntheticContent } from './synth';

const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
let root: string;
let rel: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'assets-upload-'));
  const src = join(root, 'content');
  writeSyntheticContent(src, { 'u-one': [{ path: 'a.bin', text: 'one', group: 'core' }], 'u-two': [{ path: 'b.bin', text: 'two', group: 'core' }] });
  rel = join(root, 'release');
  await buildAssetRelease({ src, out: rel, licenseFile: null, gate: GATE, requireFingerprint: false });
});
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

const GOOD_ENV = { CLOUDFLARE_ACCOUNT_ID: 'acct-test', CLOUDFLARE_R2_ACCESS_KEY_ID: 'AKIDTEST', CLOUDFLARE_R2_SECRET_ACCESS_KEY: 'secret-test' };
const EMPTY_LIST = '<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>';
const listXml = (objs: { key: string; size: number }[], next?: string): string =>
  `<ListBucketResult>${objs.map((o) => `<Contents><Key>${o.key}</Key><Size>${o.size}</Size></Contents>`).join('')}<IsTruncated>${next ? 'true' : 'false'}</IsTruncated>${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ''}</ListBucketResult>`;
const NOW = new Date('2026-12-01T10:00:00Z');

describe('SigV4', () => {
  it('reproduces the signature in the S3 documentation example (GET /test.txt with a Range header)', () => {
    const h = signV4({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { Range: 'bytes=0-9' },
      payloadSha256: EMPTY,
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      region: 'us-east-1',
      service: 's3',
      now: new Date('2013-05-24T00:00:00Z'),
    });
    expect(h.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
    expect(h['x-amz-date']).toBe('20130524T000000Z');
  });
});

describe('uploadRelease', () => {
  it('refuses without the three credentials, and names the missing variable, never a value', () => {
    expect(() => r2Credentials({ CLOUDFLARE_ACCOUNT_ID: 'acct-visible', CLOUDFLARE_R2_ACCESS_KEY_ID: 'key-visible' })).toThrow(ReleaseError);
    try {
      r2Credentials({ CLOUDFLARE_ACCOUNT_ID: 'acct-visible', CLOUDFLARE_R2_ACCESS_KEY_ID: 'key-visible' });
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toContain('CLOUDFLARE_R2_SECRET_ACCESS_KEY');
      expect(msg).not.toContain('acct-visible');
      expect(msg).not.toContain('key-visible');
    }
  });

  it('PUTs archives, then SHA256SUMS, then index.json, each signed, with the SHA-256 as metadata and no ACL', async () => {
    const calls: { method: string; url: string; headers: Record<string, string>; body: number | null }[] = [];
    const fake = (async (input: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
      let bodyLen: number | null = null;
      if (init?.body) bodyLen = (await new Response(init.body as ReadableStream).arrayBuffer()).byteLength;
      calls.push({ method, url: String(input), headers, body: bodyLen });
      if (method === 'GET') return new Response(EMPTY_LIST, { status: 200 });
      return method === 'HEAD' ? new Response(null, { status: 404 }) : new Response(null, { status: 200 });
    }) as typeof fetch;
    const logs: string[] = [];
    const r = await uploadRelease({ from: rel, bucket: 'assets-test-bucket', env: GOOD_ENV, endpoint: 'https://r2.example.test', fetch: fake, now: () => NOW, log: (l) => logs.push(l) });
    expect(r.prefix).toBe('2050/2026.12.01-1');
    const puts = calls.filter((c) => c.method === 'PUT');
    expect(puts.map((c) => c.url.split('/').pop())).toEqual(['u-one.tar', 'u-two.tar', 'content-index.tar', 'SHA256SUMS', 'index.json']);
    for (const c of puts) {
      expect(c.url.startsWith('https://r2.example.test/assets-test-bucket/2050/2026.12.01-1/')).toBe(true);
      expect(c.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDTEST\/20261201\/auto\/s3\/aws4_request,/);
      expect(c.headers['x-amz-acl']).toBeUndefined();
      expect(c.headers['x-amz-meta-sha256']).toMatch(/^[0-9a-f]{64}$/);
    }
    const archive = puts[0]!;
    const name = archive.url.split('/').pop()!;
    expect(archive.headers['x-amz-meta-sha256']).toBe(sha(readFileSync(join(rel, name))));
    expect(archive.body).toBe(readFileSync(join(rel, name)).length);
    expect(logs.join('\n')).not.toContain('secret-test');
  });

  it('skips an object already there with the same SHA-256, and stops on a different one unless overwrite is set', async () => {
    const release = JSON.parse(readFileSync(join(rel, 'index.json'), 'utf8'));
    const same = release.archives[0] as { name: string; sha256: string };
    const fake = (different: boolean) => (async (input: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') return new Response(EMPTY_LIST, { status: 200 });
      if ((init?.method ?? 'GET') === 'HEAD') {
        const isFirst = String(input).endsWith(`/${same.name}`);
        return isFirst ? new Response(null, { status: 200, headers: { 'x-amz-meta-sha256': different ? 'f'.repeat(64) : same.sha256 } }) : new Response(null, { status: 404 });
      }
      return new Response(null, { status: 200 });
    }) as typeof fetch;
    const skipped = await uploadRelease({ from: rel, bucket: 'assets-test-bucket', env: GOOD_ENV, endpoint: 'https://r2.example.test', fetch: fake(false), now: () => NOW });
    expect(skipped.skipped).toEqual([same.name]);
    await expect(uploadRelease({ from: rel, bucket: 'assets-test-bucket', env: GOOD_ENV, endpoint: 'https://r2.example.test', fetch: fake(true), now: () => NOW })).rejects.toThrow(/different SHA-256; pass --overwrite/);
  });

  it('refuses to run without credentials, before any request', async () => {
    let asked = 0;
    const fake = (async () => { asked++; return new Response(null, { status: 404 }); }) as typeof fetch;
    await expect(uploadRelease({ from: rel, bucket: 'assets-test-bucket', env: { CLOUDFLARE_ACCOUNT_ID: 'a' }, fetch: fake })).rejects.toThrow(/upload refused/);
    expect(asked).toBe(0);
  });

  describe('one version, 10 GB cap', () => {
    const OLD = '2050/2026.11.01-1';
    const NEWP = '2050/2026.12.01-1';
    const newSizes = (): number => ['u-one.tar', 'u-two.tar', 'content-index.tar', 'SHA256SUMS', 'index.json'].reduce((n, f) => n + readFileSync(join(rel, f)).length, 0);
    /** A bucket mock: serves `pages` for listing (by continuation token), records every request. */
    const bucket = (pages: Record<string, { objs: { key: string; size: number }[]; next?: string }>) => {
      const calls: { method: string; key: string; query: string }[] = [];
      const fake = (async (input: string | URL | Request, init?: RequestInit) => {
        const u = new URL(String(input));
        const method = init?.method ?? 'GET';
        calls.push({ method, key: decodeURIComponent(u.pathname.replace('/assets-test-bucket', '').replace(/^\//, '')), query: u.search });
        if (method === 'GET') {
          const page = pages[u.searchParams.get('continuation-token') ?? '']!;
          return new Response(listXml(page.objs, page.next), { status: 200 });
        }
        if (init?.body) await new Response(init.body as ReadableStream).arrayBuffer();
        return new Response(null, { status: method === 'HEAD' ? 404 : 200 });
      }) as typeof fetch;
      return { calls, fake };
    };
    const run = (fake: typeof fetch) => uploadRelease({ from: rel, bucket: 'assets-test-bucket', env: GOOD_ENV, endpoint: 'https://r2.example.test', fetch: fake, now: () => NOW });

    it('refuses when the bucket total after upload would exceed 10e9, with no PUT, DELETE or HEAD', async () => {
      // An unrelated object outside `2050/` stays, so it counts: 10e9 - 10 + new files is over the cap whatever is deleted.
      const { calls, fake } = bucket({ '': { objs: [{ key: 'other/keep.bin', size: 10e9 - 10 }, { key: `${OLD}/u-one.tar`, size: 5e9 }] } });
      await expect(run(fake)).rejects.toThrow(/upload refused: .*over the 10000000000 byte \(10 GB\)/);
      expect(calls.map((c) => c.method)).toEqual(['GET']);
    });

    it('refuses a listed key with a dot-dot or empty segment under the game prefix, before any change', async () => {
      for (const key of ['2050/../other/keep.bin', '2050/./u-one.tar', '2050//x']) {
        const { calls, fake } = bucket({ '': { objs: [{ key, size: 1 }] } });
        await expect(run(fake)).rejects.toThrow(/'\.\.' segment/);
        expect(calls.map((c) => c.method)).toEqual(['GET']);
      }
    });

    it('allows exactly 10e9 and refuses one byte more', async () => {
      const n = newSizes();
      const ok = bucket({ '': { objs: [{ key: 'other/keep.bin', size: 10e9 - n }] } });
      await expect(run(ok.fake)).resolves.toMatchObject({ prefix: NEWP });
      const over = bucket({ '': { objs: [{ key: 'other/keep.bin', size: 10e9 - n + 1 }] } });
      await expect(run(over.fake)).rejects.toThrow(/upload refused/);
      expect(over.calls.every((c) => c.method === 'GET')).toBe(true);
    });

    it('uploads first and deletes the stale set afterwards when old and new fit together, logging each delete and leaving other game prefixes alone', async () => {
      const { calls, fake } = bucket({ '': { objs: [{ key: `${OLD}/u-one.tar`, size: 100 }, { key: `${OLD}/index.json`, size: 50 }, { key: 'other/keep.bin', size: 10 }] } });
      const logs: string[] = [];
      const r = await uploadRelease({ from: rel, bucket: 'assets-test-bucket', env: GOOD_ENV, endpoint: 'https://r2.example.test', fetch: fake, now: () => NOW, log: (l) => logs.push(l) });
      expect(r.deleted).toEqual([`${OLD}/u-one.tar`, `${OLD}/index.json`]);
      const mut = calls.filter((c) => c.method === 'PUT' || c.method === 'DELETE').map((c) => `${c.method} ${c.key.split('/').slice(-2).join('/')}`);
      expect(mut).toEqual(['PUT 2026.12.01-1/u-one.tar', 'PUT 2026.12.01-1/u-two.tar', 'PUT 2026.12.01-1/content-index.tar', 'PUT 2026.12.01-1/SHA256SUMS', 'PUT 2026.12.01-1/index.json', 'DELETE 2026.11.01-1/u-one.tar', 'DELETE 2026.11.01-1/index.json']);
      expect(calls.some((c) => c.key === 'other/keep.bin' && c.method === 'DELETE')).toBe(false);
      expect(logs.filter((l) => l.includes('deleting')).length).toBe(2);
    });

    it('deletes the stale set FIRST when old plus new would exceed the cap but new alone fits', async () => {
      const { calls, fake } = bucket({ '': { objs: [{ key: `${OLD}/u-one.tar`, size: 10e9 - 10 }] } });
      const r = await run(fake);
      expect(r.deleted).toEqual([`${OLD}/u-one.tar`]);
      const mut = calls.filter((c) => c.method === 'PUT' || c.method === 'DELETE').map((c) => c.method);
      expect(mut).toEqual(['DELETE', 'PUT', 'PUT', 'PUT', 'PUT', 'PUT']);
    });

    it('pages through the listing: objects on later pages count toward the cap and are deleted', async () => {
      const { calls, fake } = bucket({
        '': { objs: [{ key: `${OLD}/u-one.tar`, size: 1 }], next: 'tok1' },
        tok1: { objs: [{ key: `${OLD}/u-two.tar`, size: 1 }], next: 'tok2' },
        tok2: { objs: [{ key: 'other/big.bin', size: 10e9 }] },
      });
      await expect(run(fake)).rejects.toThrow(/upload refused/); // only visible on the last page
      expect(calls.filter((c) => c.method === 'GET').map((c) => c.query)).toEqual(['?list-type=2', '?list-type=2&continuation-token=tok1', '?list-type=2&continuation-token=tok2']);
      const ok = bucket({ '': { objs: [{ key: `${OLD}/u-one.tar`, size: 1 }], next: 'tok1' }, tok1: { objs: [{ key: `${OLD}/u-two.tar`, size: 1 }] } });
      expect((await run(ok.fake)).deleted).toEqual([`${OLD}/u-one.tar`, `${OLD}/u-two.tar`]);
    });
  });
});
