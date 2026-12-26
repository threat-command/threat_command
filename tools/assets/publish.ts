// `assets:publish`: put the current content release (`index.json` and the `c/<sha256>` files it names, nothing else from the store) into object
// storage in the layout the game reads, then read every file back and compare SHA-256. Run it again for each release: files already there are not
// sent twice. It never deletes, never sets an ACL and never makes anything public. rclone does the transfer (docs/tools/assets-release.md).
//
// Order: the content files, checked, then `indexes/<version>.json` and LICENSE-ASSETS, and `index.json` last, so a reader never sees an index
// that names a file which is not there.
import { execFile } from 'node:child_process';
import { copyFile, link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { LICENSE_FILE, RELEASE_INDEX, sha256Bytes, sha256File } from './common';
import { runGate } from './pack';

const run = promisify(execFile);
/** The R2 free tier (decimal bytes). Going over it costs money, so it needs saying so. */
export const FREE_TIER_BYTES = 10e9;
const IMMUTABLE = 'public, max-age=31536000, immutable';

export class PublishError extends Error {
  override name = 'PublishError';
}

export interface PublishOptions {
  /** A content directory: `index.json` and `c/<sha256>`. Read only. */
  src: string;
  /** An rclone target: `r2:<bucket>/<path>` (credentials from the environment), another configured remote, or a local directory. */
  remote: string;
  licenseFile: string;
  gate: string;
  requireFingerprint?: boolean;
  allowOverFreeTier?: boolean;
  /** Where the release is staged as hard links (the same volume as `src`). Default: next to `src`, so nothing is written inside it. */
  stageRoot?: string;
  /** Check and list, upload nothing. */
  dryRun?: boolean;
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
}

export interface PublishResult {
  version: string;
  files: number;
  bytes: number;
  /** What the whole bucket (or directory) holds afterwards, or would hold on a dry run. */
  totalBytes: number;
  verified: number;
}

/** The environment rclone reads the `r2:` remote from, so no config file ever holds the keys. */
export function r2Env(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const need = (name: string): string => {
    const v = env[name];
    if (v === undefined || v === '') throw new PublishError(`${name} is not set; publishing to R2 needs the account id and an R2 S3 key pair in the environment`);
    return v;
  };
  return {
    ...env,
    RCLONE_CONFIG: '/dev/null',
    RCLONE_CONFIG_R2_TYPE: 's3',
    RCLONE_CONFIG_R2_PROVIDER: 'Cloudflare',
    RCLONE_CONFIG_R2_NO_CHECK_BUCKET: 'true',
    RCLONE_CONFIG_R2_ENDPOINT: `https://${need('CLOUDFLARE_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    RCLONE_CONFIG_R2_ACCESS_KEY_ID: need('TC_R2_WRITE_ACCESS_KEY_ID'),
    RCLONE_CONFIG_R2_SECRET_ACCESS_KEY: need('TC_R2_WRITE_SECRET_ACCESS_KEY'),
  };
}

interface Listed {
  Path: string;
  Size: number;
}

export async function publishContent(opts: PublishOptions): Promise<PublishResult> {
  const log = opts.log ?? (() => {});
  const base = opts.env ?? process.env;
  const env = opts.remote.startsWith('r2:') ? r2Env(base) : base;
  const remote = opts.remote.replace(/\/+$/, '');
  const src = resolve(opts.src);

  const rclone = async (args: string[]): Promise<string> => {
    try {
      return (await run('rclone', args, { env, maxBuffer: 1 << 28 })).stdout;
    } catch (e) {
      const err = e as { code?: unknown; stderr?: string; message: string };
      if (err.code === 'ENOENT') throw new PublishError('rclone is not installed');
      throw Object.assign(new PublishError(`rclone ${args[0]} failed:\n${(err.stderr ?? err.message).trim().split('\n').slice(-8).join('\n')}`), { exit: err.code });
    }
  };
  /** A directory that does not exist yet holds nothing (rclone exit 3). Any other failure stops the run: never upload into what cannot be listed. */
  const list = async (target: string): Promise<Listed[]> => {
    try {
      return JSON.parse(await rclone(['lsjson', '-R', '--files-only', '--no-mimetype', '--no-modtime', target])) as Listed[];
    } catch (e) {
      if ((e as { exit?: unknown }).exit === 3) return [];
      throw e;
    }
  };

  const raw = await readFile(join(src, RELEASE_INDEX));
  const v = validateContentIndex(JSON.parse(raw.toString('utf8')));
  if (!v.ok || v.value === undefined) throw new PublishError(`${join(src, RELEASE_INDEX)} is not a valid content index`);
  const index: ContentIndexV0 = v.value;
  if (!/^[A-Za-z0-9._-]+$/.test(index.version)) throw new PublishError(`bad version in the index: ${index.version}`);
  const blobs = new Map<string, number>();
  for (const files of Object.values(index.packs)) for (const f of Object.values(files)) blobs.set(f.hash, f.size);
  const bytes = [...blobs.values()].reduce((a, s) => a + s, 0);
  log(`content ${index.game} ${index.version}: ${blobs.size} files, ${bytes} bytes`);

  // The stage holds exactly the release, as hard links: what the gate reads and what rclone sends are the same files.
  const stage = await mkdtemp(join(opts.stageRoot ?? dirname(src), '.publish-'));
  try {
    await mkdir(join(stage, 'c'));
    await mkdir(join(stage, 'indexes'));
    for (const [hash, size] of blobs) {
      const got = await sha256File(join(src, 'c', hash));
      if (got.sha256 !== hash || got.bytes !== size) throw new PublishError(`c/${hash} is damaged: its bytes do not match its name and the index's size`);
      await link(join(src, 'c', hash), join(stage, 'c', hash));
    }
    const indexCopy = `indexes/${index.version}.json`;
    await writeFile(join(stage, indexCopy), raw);
    await writeFile(join(stage, RELEASE_INDEX), raw);
    await copyFile(opts.licenseFile, join(stage, LICENSE_FILE));
    log('running the EA gate over the release');
    await runGate(opts.gate, stage, opts.requireFingerprint ?? true, log);

    // What is there now, over the whole bucket: the free tier is counted per account, not per folder.
    const colon = remote.indexOf(':');
    const bucket = colon > 0 ? remote.slice(0, colon + 1) + remote.slice(colon + 1).split('/')[0] : remote;
    const sub = remote.slice(bucket.length).replace(/^\//, '');
    const there = await list(bucket);
    const have = new Map(there.map((f) => [f.Path, f.Size]));
    const held = there.reduce((a, f) => a + f.Size, 0);
    log(`${bucket} holds ${there.length} files, ${held} bytes`);

    const incoming: [string, number][] = [
      ...[...blobs].map(([h, s]): [string, number] => [`c/${h}`, s]),
      [indexCopy, raw.length],
      [RELEASE_INDEX, raw.length],
      [LICENSE_FILE, (await readFile(opts.licenseFile)).length],
    ];
    const totalBytes = incoming.reduce((a, [path, size]) => a + size - (have.get(sub === '' ? path : `${sub}/${path}`) ?? 0), held);
    log(`after this publish: ${totalBytes} bytes`);
    if (totalBytes > FREE_TIER_BYTES && opts.allowOverFreeTier !== true) {
      throw new PublishError(`this would hold ${totalBytes} bytes, over the ${FREE_TIER_BYTES} byte free tier (storage above it is billed). Nothing was written. Pass --allow-over-free-tier to accept the cost.`);
    }
    if (opts.dryRun === true) return { version: index.version, files: blobs.size, bytes, totalBytes, verified: 0 };

    const header = (value: string): string[] => ['--header-upload', `Cache-Control: ${value}`];
    /** Downloads each file again and compares its SHA-256 with what was sent. */
    const verify = async (expected: Map<string, string>): Promise<number> => {
      const names = join(stage, '.names');
      await writeFile(names, [...expected.keys()].map((n) => `${n}\n`).join(''));
      const out = await rclone(['hashsum', 'SHA-256', remote, '--download', '--files-from', names, '--checkers', '16']);
      const got = new Map(out.split('\n').filter((l) => l !== '').map((l): [string, string] => [l.slice(l.indexOf('  ') + 2), l.slice(0, l.indexOf('  '))]));
      const wrong = [...expected].filter(([name, sha]) => got.get(name) !== sha).map(([name]) => name);
      if (wrong.length > 0) throw new PublishError(`${wrong.length} files read back from ${remote} are missing or differ, e.g. ${wrong.slice(0, 5).join(', ')}`);
      return expected.size;
    };

    log('uploading the content files');
    await rclone(['copy', join(stage, 'c'), `${remote}/c`, '--checksum', '--transfers', '16', ...header(IMMUTABLE), '--header-upload', 'Content-Type: application/octet-stream']);
    log('reading the content files back');
    let verified = await verify(new Map([...blobs.keys()].map((h): [string, string] => [`c/${h}`, h])));

    await rclone(['copyto', join(stage, indexCopy), `${remote}/${indexCopy}`, '--checksum', ...header('no-cache')]);
    await rclone(['copyto', join(stage, LICENSE_FILE), `${remote}/${LICENSE_FILE}`, '--checksum', ...header('no-cache')]);
    await rclone(['copyto', join(stage, RELEASE_INDEX), `${remote}/${RELEASE_INDEX}`, '--checksum', ...header('no-cache')]);
    const indexSha = sha256Bytes(raw);
    verified += await verify(new Map([[indexCopy, indexSha], [RELEASE_INDEX, indexSha], [LICENSE_FILE, (await sha256File(opts.licenseFile)).sha256]]));
    log(`${remote}: content ${index.version} published, ${verified} files read back and matching`);
    return { version: index.version, files: blobs.size, bytes, totalBytes, verified };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
