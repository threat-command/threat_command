// npm run assets:publish | assets:pack | assets:fetch | assets:upload  (docs/tools/assets-release.md)
//
//   publish --remote <rclone target> [--src <content dir>] [--stage <dir>] [--dry-run] [--allow-over-free-tier] [--no-fingerprint]  (R2 credentials: env only)
//   pack    --out <dir> [--src <content dir>] [--license <file>] [--no-fingerprint]
//   fetch   [--base <url>] [--dest <content dir>] [--cache <dir>] [--keep-archives]   (base: --base, TC_ASSETS_URL or the public game)
//   upload  --from <release dir> --bucket <name> [--prefix <key prefix>] [--overwrite]  (credentials: env only)
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAssetRelease } from './pack';
import { fetchAssetRelease } from './fetch';
import { uploadRelease } from './upload';
import { publishContent } from './publish';
import { LICENSE_FILE } from './common';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const GATE = join(REPO, 'scripts/release/check-no-ea-data');
const DEFAULT_CONTENT = join(REPO, 'packs/2050-dist');
/** The public game's own content directory, so fetch needs no setting. */
export const DEFAULT_ASSETS_URL = 'https://threat-command.com/__gen/content/';

const USAGE = `usage:
  npm run assets:publish -- --remote <r2:bucket/path> [--src <content dir>] [--stage <dir>] [--dry-run] [--allow-over-free-tier] [--no-fingerprint]
  npm run assets:pack -- --out <dir> [--src <content dir>] [--license <file>] [--no-fingerprint]
  npm run assets:fetch -- [--base <url>] [--dest <content dir>] [--cache <dir>] [--keep-archives]
  npm run assets:upload -- --from <release dir> --bucket <name> [--prefix <key>] [--overwrite]`;

function parse(argv: string[]): { cmd: string; flags: Map<string, string | true> } {
  const [cmd = '', ...rest] = argv;
  const flags = new Map<string, string | true>();
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] ?? '';
    if (!a.startsWith('--')) throw new Error(`unexpected argument "${a}"\n${USAGE}`);
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(a.slice(2), next);
      i++;
    } else flags.set(a.slice(2), true);
  }
  return { cmd, flags };
}

const str = (f: Map<string, string | true>, k: string): string | undefined => {
  const v = f.get(k);
  return typeof v === 'string' ? v : undefined;
};

async function main(): Promise<number> {
  const { cmd, flags } = parse(process.argv.slice(2));
  const log = (line: string): void => console.log(line);
  if (cmd === 'pack') {
    const out = str(flags, 'out');
    if (out === undefined) throw new Error(`pack needs --out <dir>\n${USAGE}`);
    const licenseArg = str(flags, 'license');
    const repoLicense = join(REPO, LICENSE_FILE);
    await buildAssetRelease({
      src: resolve(str(flags, 'src') ?? DEFAULT_CONTENT),
      out: resolve(out),
      licenseFile: licenseArg !== undefined ? resolve(licenseArg) : existsSync(repoLicense) ? repoLicense : null,
      gate: GATE,
      requireFingerprint: !flags.has('no-fingerprint'),
      log,
    });
    return 0;
  }
  if (cmd === 'fetch') {
    const base = str(flags, 'base') ?? (process.env.TC_ASSETS_URL?.trim() || DEFAULT_ASSETS_URL);
    const dest = resolve(str(flags, 'dest') ?? DEFAULT_CONTENT);
    const r = await fetchAssetRelease({
      base,
      dest,
      cache: resolve(str(flags, 'cache') ?? join(dest, '.downloads')),
      keepArchives: flags.has('keep-archives'),
      log,
    });
    log(`fetched ${r.version}: ${r.blobs} files written this run${r.applied.length > 0 ? ` from ${r.applied.length} archives` : ''}`);
    return 0;
  }
  if (cmd === 'publish') {
    const remote = str(flags, 'remote') ?? process.env.TC_ASSETS_REMOTE;
    if (remote === undefined) throw new Error(`publish needs --remote <rclone target> or TC_ASSETS_REMOTE\n${USAGE}`);
    const r = await publishContent({
      src: resolve(str(flags, 'src') ?? DEFAULT_CONTENT),
      remote,
      licenseFile: join(REPO, LICENSE_FILE),
      gate: GATE,
      requireFingerprint: !flags.has('no-fingerprint'),
      allowOverFreeTier: flags.has('allow-over-free-tier'),
      dryRun: flags.has('dry-run'),
      ...(str(flags, 'stage') !== undefined ? { stageRoot: resolve(str(flags, 'stage') as string) } : {}),
      log,
    });
    log(flags.has('dry-run') ? `dry run: ${r.files} files of ${r.version} checked, nothing written` : `published ${r.version}: ${r.files} files, ${r.bytes} bytes, ${r.verified} read back and matching`);
    return 0;
  }
  if (cmd === 'upload') {
    const from = str(flags, 'from');
    const bucket = str(flags, 'bucket') ?? process.env.TC_ASSETS_BUCKET;
    if (from === undefined) throw new Error(`upload needs --from <release dir>\n${USAGE}`);
    if (bucket === undefined) throw new Error('upload needs --bucket <name> or TC_ASSETS_BUCKET');
    const r = await uploadRelease({ from: resolve(from), bucket, ...(str(flags, 'prefix') !== undefined ? { prefix: str(flags, 'prefix') as string } : {}), overwrite: flags.has('overwrite'), log });
    log(`uploaded ${r.uploaded.length} objects under ${r.prefix}/, ${r.skipped.length} already there`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main().then(
  (code) => { process.exitCode = code; },
  (e: unknown) => {
    const err = e as { name?: string; message?: string };
    console.error(`${err.name ?? 'Error'}: ${err.message ?? String(e)}`);
    process.exitCode = 1;
  },
);
