// `assets:publish` through real rclone into a local directory (the same commands it runs against R2), and `assets:fetch` reading that layout back.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ArchiveIntegrityError, fetchAssetRelease } from '../fetch';
import { publishContent, r2Env } from '../publish';
import type { PublishOptions } from '../publish';
import { GATE, serveDir, sha, writeSyntheticContent } from './synth';

const hasRclone = ((): boolean => {
  try {
    execFileSync('rclone', ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    console.error('[publish] SKIPPED: rclone is not installed');
    return false;
  }
})();

const ALPHA = sha(Buffer.from('alpha one\n'));
const BETA = sha(Buffer.from('{"beta":1}\n'));
let root: string;
let src: string;
let license: string;
let n = 0;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'assets-publish-'));
  src = join(root, 'content');
  writeSyntheticContent(src, {
    'u-alpha': [{ path: 'anims/a.glb', text: 'alpha one', group: 'unit:Alpha' }],
    'u-beta': [{ path: 'bindings.json', text: '{"beta":1}', group: 'core' }],
  });
  // An older build's file and the encode cache: neither belongs to the current release.
  writeFileSync(join(src, 'c', sha(Buffer.from('old build'))), 'old build');
  mkdirSync(join(src, '.cache'));
  writeFileSync(join(src, '.cache', 'encode'), 'cache');
  license = join(root, 'LICENSE-ASSETS');
  writeFileSync(license, 'licence text\n');
});
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

const to = (): string => join(root, `bucket-${++n}`);
const publish = (remote: string, extra: Partial<PublishOptions> = {}) => publishContent({ src, remote, licenseFile: license, gate: GATE, requireFingerprint: false, ...extra });

describe.skipIf(!hasRclone)('publishContent', () => {
  it('writes only the current release, reads it back, and leaves other files alone', async () => {
    const remote = to();
    mkdirSync(remote);
    writeFileSync(join(remote, 'keep.txt'), 'someone else');
    const r = await publish(remote);
    expect(readdirSync(join(remote, 'c')).sort()).toEqual([ALPHA, BETA].sort());
    expect(readdirSync(remote).sort()).toEqual(['LICENSE-ASSETS', 'c', 'index.json', 'indexes', 'keep.txt']);
    expect(readFileSync(join(remote, 'index.json'))).toEqual(readFileSync(join(src, 'index.json')));
    expect(r.files).toBe(2);
    expect(r.verified).toBe(5);
    expect(readdirSync(root).filter((f) => f.startsWith('.publish-'))).toEqual([]);
    expect((await publish(remote)).verified).toBe(5);
  });

  it('a file already there with other bytes of the same size is replaced', async () => {
    const remote = to();
    await publish(remote);
    writeFileSync(join(remote, 'c', ALPHA), 'ALPHA ONE\n');
    await publish(remote);
    expect(readFileSync(join(remote, 'c', ALPHA), 'utf8')).toBe('alpha one\n');
  });

  it('a damaged source file stops the run before anything is written', async () => {
    const bad = join(root, 'damaged');
    writeSyntheticContent(bad, { 'u-alpha': [{ path: 'a', text: 'alpha one', group: 'core' }] });
    appendFileSync(join(bad, 'c', ALPHA), '!');
    const remote = to();
    await expect(publish(remote, { src: bad })).rejects.toThrow(/is damaged/);
    expect(existsSync(remote)).toBe(false);
  });

  it('a dry run writes nothing', async () => {
    const remote = to();
    expect((await publish(remote, { dryRun: true })).verified).toBe(0);
    expect(existsSync(remote)).toBe(false);
  });

  it('refuses to pass the free tier unless told to', async () => {
    const remote = to();
    mkdirSync(remote);
    execFileSync('truncate', ['-s', '10000000000', join(remote, 'big')]);
    await expect(publish(remote)).rejects.toThrow(/free tier.*Nothing was written/);
    expect(readdirSync(remote)).toEqual(['big']);
    await publish(remote, { allowOverFreeTier: true });
    expect(existsSync(join(remote, 'index.json'))).toBe(true);
  });

  it('r2 refuses without keys, and builds the endpoint from the account id', () => {
    expect(() => r2Env({})).toThrow(/CLOUDFLARE_ACCOUNT_ID is not set/);
    const env = r2Env({ CLOUDFLARE_ACCOUNT_ID: 'acct', TC_R2_WRITE_ACCESS_KEY_ID: 'id', TC_R2_WRITE_SECRET_ACCESS_KEY: 'secret' });
    expect(env.RCLONE_CONFIG_R2_ENDPOINT).toBe('https://acct.r2.cloudflarestorage.com');
  });
});

describe.skipIf(!hasRclone)('fetching what was published', () => {
  it('installs every indexed file, the licence and the index; a second run downloads no content file', async () => {
    const remote = to();
    await publish(remote);
    const srv = await serveDir(remote);
    try {
      const dest = join(root, 'fetched');
      const r = await fetchAssetRelease({ base: srv.base, dest, cache: join(dest, '.downloads') });
      expect(r.blobs).toBe(2);
      expect(readFileSync(join(dest, 'c', ALPHA), 'utf8')).toBe('alpha one\n');
      expect(readFileSync(join(dest, 'c', BETA), 'utf8')).toBe('{"beta":1}\n');
      expect(readFileSync(join(dest, 'LICENSE-ASSETS'), 'utf8')).toBe('licence text\n');
      expect(readFileSync(join(dest, 'index.json'))).toEqual(readFileSync(join(src, 'index.json')));
      const before = srv.requests.filter((q) => q.path.includes('c/')).length;
      expect((await fetchAssetRelease({ base: srv.base, dest, cache: join(dest, '.downloads') })).blobs).toBe(0);
      expect(srv.requests.filter((q) => q.path.includes('c/')).length).toBe(before);
    } finally {
      await srv.close();
    }
  });

  it('a file that does not match its name is refused and no index is written', async () => {
    const remote = to();
    await publish(remote);
    writeFileSync(join(remote, 'c', ALPHA), 'ALPHA ONE\n');
    const srv = await serveDir(remote);
    try {
      const dest = join(root, 'refused');
      await expect(fetchAssetRelease({ base: srv.base, dest, cache: join(dest, '.downloads') })).rejects.toThrow(ArchiveIntegrityError);
      expect(existsSync(join(dest, 'c', ALPHA))).toBe(false);
      expect(existsSync(join(dest, 'index.json'))).toBe(false);
    } finally {
      await srv.close();
    }
  });
});
