// `assets:upload`: put a built release into a Cloudflare R2 bucket over the S3-compatible API (docs/tools/assets-release.md).
//
// Credentials come from the environment only and are never printed: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_R2_ACCESS_KEY_ID and
// CLOUDFLARE_R2_SECRET_ACCESS_KEY (an R2 API token's S3 key pair). Without them the run refuses. The bucket is named by --bucket or
// TC_ASSETS_BUCKET. Nothing here sets an ACL or public access: whether the bucket is public is decided in Cloudflare, not by this tool.
//
// Order: the archives, then SHA256SUMS, then index.json, so index.json (the thing a fetch starts from) only appears once every archive is there.
// An object that already exists with the same SHA-256 is skipped; one with a different SHA-256 stops the run unless `overwrite` is set.
//
// One version only (solar.io: "if we go over 10gb of storage I have to start paying"): the R2 free tier is 10 GB, so the bucket holds ONE release.
// Before any mutating request the whole bucket is listed (ListObjectsV2, paged) and the run refuses, with no PUT and no DELETE, when
// (bytes of objects that stay) + (bytes of the new release) would exceed BUCKET_CAP_BYTES (10e9, decimal). The stale set is every object under
// the game's top-level key (the first segment of the prefix, e.g. `2050/`) that is not a file of the new release; objects elsewhere in the
// bucket count toward the cap but are never deleted. Ordering keeps the bucket under the cap at every moment: if old + new fit together the
// new files go up first (index.json last) and the stale keys are deleted afterwards, so a failed upload leaves the old release intact; if
// they do not fit (the normal case at ~9 GB) the stale keys are deleted FIRST, then the upload runs. In that case a failed upload leaves the
// bucket without a complete release, and the run is simply repeated. Every delete is logged.
//
// UNTESTED against Cloudflare R2: the signing is checked against the S3 documentation example (tests/sigv4.test.ts) and the request shape
// against a mock. A single PUT per archive (each is under 2 GiB); a dropped upload is retried from the start, not resumed.
import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { ReleaseError, parseReleaseIndex } from './fetch';
import { RELEASE_INDEX, SHA256SUMS, sha256File } from './common';
import type { ReleaseIndex } from './common';
import { signV4 } from './sigv4';

export const R2_ENV = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_R2_ACCESS_KEY_ID', 'CLOUDFLARE_R2_SECRET_ACCESS_KEY'] as const;

export interface UploadOptions {
  /** The directory `pack` wrote. */
  from: string;
  bucket: string;
  /** The key prefix, e.g. `2050/2026.11.11-6`. Default: the game and version of the release. */
  prefix?: string;
  overwrite?: boolean;
  env?: NodeJS.ProcessEnv;
  /** Replaces the R2 endpoint (tests only). */
  endpoint?: string;
  fetch?: typeof fetch;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface R2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** The three values, or a refusal that names the missing variables (never their values). */
export function r2Credentials(env: NodeJS.ProcessEnv): R2Credentials {
  const missing = R2_ENV.filter((k) => (env[k] ?? '').trim() === '');
  if (missing.length > 0) throw new ReleaseError(`upload refused: set ${missing.join(', ')} (Infisical), then run again`);
  return {
    accountId: (env.CLOUDFLARE_ACCOUNT_ID ?? '').trim(),
    accessKeyId: (env.CLOUDFLARE_R2_ACCESS_KEY_ID ?? '').trim(),
    secretAccessKey: (env.CLOUDFLARE_R2_SECRET_ACCESS_KEY ?? '').trim(),
  };
}

export interface UploadResult {
  prefix: string;
  uploaded: string[];
  skipped: string[];
  /** Keys deleted because they were not part of the new release. */
  deleted: string[];
}

/** R2's free tier: 10 GB, decimal. */
export const BUCKET_CAP_BYTES = 10e9;

interface BucketObject {
  key: string;
  size: number;
}

const unxml = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Every object in the bucket (ListObjectsV2, following continuation tokens). */
async function listBucket(f: typeof fetch, endpoint: URL, bucket: string, sign: (method: string, url: URL) => Record<string, string>): Promise<BucketObject[]> {
  const out: BucketObject[] = [];
  let token: string | undefined;
  for (;;) {
    const url = new URL(`/${bucket}`, endpoint);
    url.searchParams.set('list-type', '2');
    if (token !== undefined) url.searchParams.set('continuation-token', token);
    const res = await f(url.href, { method: 'GET', headers: sign('GET', url) });
    if (!res.ok) throw new ReleaseError(`listing the bucket returned HTTP ${res.status}`);
    const xml = await res.text();
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(m[1]!)?.[1];
      const size = /<Size>(\d+)<\/Size>/.exec(m[1]!)?.[1];
      if (key === undefined || size === undefined) throw new ReleaseError('the bucket listing has an object without a key or size');
      out.push({ key: unxml(key), size: Number(size) });
    }
    const next = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
    if (/<IsTruncated>true<\/IsTruncated>/.test(xml)) {
      if (next === undefined) throw new ReleaseError('the bucket listing is truncated without a continuation token');
      token = unxml(next);
    } else return out;
  }
}

export async function uploadRelease(opts: UploadOptions): Promise<UploadResult> {
  const creds = r2Credentials(opts.env ?? process.env);
  const log = opts.log ?? (() => {});
  const f = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  const release: ReleaseIndex = parseReleaseIndex(await readFile(join(opts.from, RELEASE_INDEX), 'utf8'));
  const prefix = (opts.prefix ?? `${release.game}/${release.version}`).replace(/^\/+|\/+$/g, '');
  if (!/^[A-Za-z0-9._/-]+$/.test(prefix) || prefix.split('/').some((s) => s === '' || s === '.' || s === '..')) throw new ReleaseError(`bad key prefix: ${prefix}`);
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(opts.bucket)) throw new ReleaseError('the bucket name is not valid (set --bucket or TC_ASSETS_BUCKET)');
  const endpoint = new URL(opts.endpoint ?? `https://${creds.accountId}.r2.cloudflarestorage.com`);

  const files: { name: string; sha256: string; bytes: number }[] = release.archives.map((a) => ({ name: a.name, sha256: a.sha256, bytes: a.bytes }));
  for (const name of [SHA256SUMS, RELEASE_INDEX]) {
    const { sha256, bytes } = await sha256File(join(opts.from, name));
    files.push({ name, sha256, bytes });
  }

  const auth = { accessKeyId: creds.accessKeyId, secretAccessKey: creds.secretAccessKey, region: 'auto', service: 's3' };
  const keyUrl = (key: string): URL => new URL(`/${opts.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`, endpoint);

  // Size the bucket and decide, before anything is changed.
  const listing = await listBucket(f, endpoint, opts.bucket, (method, url) => signV4({ ...auth, method, url, headers: {}, payloadSha256: EMPTY_SHA256, now: now() }));
  const newKeys = new Set(files.map((x) => `${prefix}/${x.name}`));
  const managed = `${prefix.split('/')[0]}/`;
  const odd = listing.find((o) => o.key.startsWith(managed) && o.key.split('/').some((seg) => seg === '' || seg === '.' || seg === '..'));
  if (odd) throw new ReleaseError(`upload refused: the bucket holds a key with an empty, '.' or '..' segment (${odd.key}); a delete of it could resolve outside ${managed}. Remove it by hand. Nothing was changed.`);
  const stale = listing.filter((o) => o.key.startsWith(managed) && !newKeys.has(o.key));
  const staleKeys = new Set(stale.map((o) => o.key));
  const newBytes = files.reduce((n, x) => n + x.bytes, 0);
  const otherBytes = listing.filter((o) => !newKeys.has(o.key)).reduce((n, o) => n + o.size, 0); // everything that is not a file of the new release
  const keptBytes = listing.filter((o) => !newKeys.has(o.key) && !staleKeys.has(o.key)).reduce((n, o) => n + o.size, 0);
  const finalTotal = keptBytes + newBytes;
  if (finalTotal > BUCKET_CAP_BYTES) {
    throw new ReleaseError(`upload refused: the bucket would hold ${finalTotal} bytes after this upload (${keptBytes} that stay + ${newBytes} new), over the ${BUCKET_CAP_BYTES} byte (10 GB) free-tier cap. Nothing was changed.`);
  }
  const deleteFirst = otherBytes + newBytes > BUCKET_CAP_BYTES; // old and new together would not fit

  const result: UploadResult = { prefix, uploaded: [], skipped: [], deleted: [] };
  const deleteStale = async (): Promise<void> => {
    for (const o of stale) {
      log(`${o.key}: deleting (not part of this release, ${o.size} bytes)`);
      const url = keyUrl(o.key);
      const del = await f(url.href, { method: 'DELETE', headers: signV4({ ...auth, method: 'DELETE', url, headers: {}, payloadSha256: EMPTY_SHA256, now: now() }) });
      if (!del.ok && del.status !== 404) throw new ReleaseError(`${o.key}: delete returned HTTP ${del.status}`);
      result.deleted.push(o.key);
    }
  };
  if (deleteFirst) {
    log(`old and new releases together would exceed the cap: deleting ${stale.length} stale object(s) before uploading`);
    await deleteStale();
  }
  for (const file of files) {
    const key = `${prefix}/${file.name}`;
    const url = keyUrl(key);
    const head = await f(url.href, { method: 'HEAD', headers: signV4({ ...auth, method: 'HEAD', url, headers: {}, payloadSha256: EMPTY_SHA256, now: now() }) });
    if (head.status === 200) {
      if (head.headers.get('x-amz-meta-sha256') === file.sha256) {
        log(`${key}: already there with the same SHA-256, skipped`);
        result.skipped.push(file.name);
        continue;
      }
      if (opts.overwrite !== true) throw new ReleaseError(`${key} exists with a different SHA-256; pass --overwrite to replace it`);
    } else if (head.status !== 404) {
      throw new ReleaseError(`${key}: HEAD returned HTTP ${head.status}`);
    }
    const headers = {
      'content-type': file.name.endsWith('.json') || file.name === SHA256SUMS ? 'application/json' : 'application/x-tar',
      'content-length': String(file.bytes),
      'x-amz-meta-sha256': file.sha256,
    };
    const body = Readable.toWeb(createReadStream(join(opts.from, file.name))) as unknown as ReadableStream;
    log(`${key}: uploading ${file.bytes} bytes`);
    const put = await f(url.href, {
      method: 'PUT',
      headers: signV4({ ...auth, method: 'PUT', url, headers, payloadSha256: file.sha256, now: now() }),
      body,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    if (!put.ok) throw new ReleaseError(`${key}: upload returned HTTP ${put.status}`);
    result.uploaded.push(file.name);
  }
  if (!deleteFirst) await deleteStale();
  return result;
}

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
