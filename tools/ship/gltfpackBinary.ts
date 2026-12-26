// Finds, or fetches by checksum, the pinned gltfpack native binary (tools.json). A build-time tool kept under tools/ship/.bin (gitignored), never in the game bundle.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BIN_DIR = join(HERE, '.bin');

interface ToolAsset { url: string; zipSha256: string; binary: string; arch?: string[] }
interface ToolsFile { gltfpack: { version: string; assets: Record<string, ToolAsset> } }

export const toolsFile = (): ToolsFile => JSON.parse(readFileSync(join(HERE, 'tools.json'), 'utf8')) as ToolsFile;
export const GLTFPACK_VERSION = (): string => toolsFile().gltfpack.version;

/** The gltfpack to run: $GLTFPACK, else the pinned download under tools/ship/.bin, else null. */
export function findGltfpack(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.GLTFPACK !== undefined && env.GLTFPACK !== '') return existsSync(env.GLTFPACK) ? env.GLTFPACK : null;
  const asset = toolsFile().gltfpack.assets[process.platform];
  if (asset === undefined) return null;
  const path = join(BIN_DIR, asset.binary);
  return existsSync(path) ? path : null;
}

/** Why the pinned gltfpack has no build for this machine, or null when it has one. Set GLTFPACK to a gltfpack binary to use another. */
export function gltfpackUnsupported(platform: string = process.platform, arch: string = process.arch): string | null {
  const asset = toolsFile().gltfpack.assets[platform];
  if (asset === undefined) return `no pinned gltfpack ${GLTFPACK_VERSION()} for platform ${platform}; set GLTFPACK to a gltfpack ${GLTFPACK_VERSION()} binary`;
  if (asset.arch !== undefined && !asset.arch.includes(arch)) return `the pinned gltfpack ${GLTFPACK_VERSION()} for ${platform} is built for ${asset.arch.join('/')} only, not ${arch}; set GLTFPACK to a gltfpack ${GLTFPACK_VERSION()} binary`;
  return null;
}

/** Downloads the pinned gltfpack for this OS, refusing a file whose SHA-256 is not the one in tools.json. */
export async function installGltfpack(): Promise<string> {
  const unsupported = gltfpackUnsupported();
  if (unsupported !== null) throw new Error(unsupported);
  const asset = toolsFile().gltfpack.assets[process.platform]!;
  if (process.platform !== 'win32' && spawnSync('unzip', ['-v'], { stdio: 'ignore' }).error !== undefined) throw new Error('unzip is not installed, and `npm run ship -- tools` needs it to unpack gltfpack; install it (for example `sudo apt install unzip`) and run the command again');
  mkdirSync(BIN_DIR, { recursive: true });
  const res = await fetch(asset.url);
  if (!res.ok) throw new Error(`gltfpack download failed: HTTP ${res.status} for ${asset.url}`);
  const zip = new Uint8Array(await res.arrayBuffer());
  const got = createHash('sha256').update(zip).digest('hex');
  if (got !== asset.zipSha256) throw new Error(`gltfpack download has the wrong checksum: expected ${asset.zipSha256}, got ${got}; nothing was installed`);
  const zipPath = join(BIN_DIR, 'gltfpack.zip');
  writeFileSync(zipPath, zip);
  try {
    if (process.platform === 'win32') execFileSync('tar', ['-xf', zipPath, '-C', BIN_DIR]);
    else execFileSync('unzip', ['-o', '-q', zipPath, '-d', BIN_DIR]);
  } finally { rmSync(zipPath, { force: true }); }
  const bin = join(BIN_DIR, asset.binary);
  if (process.platform !== 'win32') chmodSync(bin, 0o755);
  return bin;
}
