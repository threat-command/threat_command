// `assets:pack`: the 2050 content release (docs/tools/assets-release.md) as per-pack archives, SHA256SUMS and index.json.
//
// For each archive: every blob is checked against its name and the index's size (a blob that does not hash to its name stops the run), the
// archive's files are staged as hard links in a scratch folder, the EA gate (scripts/release/check-no-ea-data) runs over that folder, and only
// then is the tar written. The tar is the staged folder's content, so what the gate read is what ships.
import { execFile } from 'node:child_process';
import { copyFile, link, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { ARCHIVE_HARD_LIMIT_BYTES, ARCHIVE_PAYLOAD_BYTES, planArchives } from './plan';
import type { ArchivePlan } from './plan';
import { ARCHIVE_SCHEMA, LICENSE_FILE, LICENSE_PLACEHOLDER, PROVENANCE, RELEASE_INDEX, RELEASE_SCHEMA, SHA256SUMS, readOptional, sha256Bytes, sha256File } from './common';
import type { Provenance, ProvenanceEntry, ReleaseArchive, ReleaseIndex } from './common';
import { writeTar } from './tar';
import type { TarSource } from './tar';

const run = promisify(execFile);
const STAGE = '.stage';

export class PackError extends Error {
  override name = 'PackError';
}

export interface PackOptions {
  /** A content directory: `index.json` and `c/<sha256>`. Read only. */
  src: string;
  /** Created if missing. Must not be `src` or inside it. */
  out: string;
  /** The repository's LICENSE-ASSETS, or null to ship the placeholder. */
  licenseFile: string | null;
  /** The EA gate script (scripts/release/check-no-ea-data). */
  gate: string;
  /** Pass --require-fingerprint to the gate: a run without GEN_ZH_DATA then fails. Default true. */
  requireFingerprint?: boolean;
  maxPayloadBytes?: number;
  log?: (line: string) => void;
}

/** Hard links into the stage (no second copy of the bytes); a copy when the link is refused (another volume, a FAT disk). */
async function stageFile(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  try {
    await link(from, to);
  } catch {
    await copyFile(from, to);
  }
}

async function readIndex(src: string): Promise<{ index: ContentIndexV0; raw: Buffer }> {
  const raw = await readOptional(join(src, RELEASE_INDEX));
  if (raw === null) throw new PackError(`${src} has no ${RELEASE_INDEX}: pass the content directory (the output of npm run ship)`);
  let json: unknown;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch {
    throw new PackError(`${join(src, RELEASE_INDEX)} is not JSON`);
  }
  const v = validateContentIndex(json);
  if (!v.ok || v.value === undefined) throw new PackError(`${RELEASE_INDEX} is invalid: ${v.errors.slice(0, 5).map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return { index: v.value, raw };
}

async function prepareOut(out: string): Promise<void> {
  await mkdir(out, { recursive: true });
  for (const name of await readdir(out)) {
    if (name === RELEASE_INDEX || name === SHA256SUMS || name === STAGE || /\.tar(\.part)?$/.test(name)) {
      await rm(join(out, name), { recursive: true, force: true });
    } else {
      throw new PackError(`${out} holds ${JSON.stringify(name)}, which this tool did not write: pass an empty directory`);
    }
  }
}

export async function runGate(gate: string, dir: string, requireFingerprint: boolean, log: (l: string) => void): Promise<void> {
  const args = [gate, dir, ...(requireFingerprint ? ['--require-fingerprint'] : [])];
  try {
    const { stdout, stderr } = await run(process.execPath, args, { maxBuffer: 1 << 26, env: process.env });
    for (const line of `${stdout}${stderr}`.split('\n')) if (/warning|NOT RUN|notice/i.test(line)) log(`  gate: ${line.trim()}`);
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message: string };
    const out = `${err.stdout ?? ''}${err.stderr ?? ''}`.trim().split('\n').slice(0, 12).join('\n');
    throw new PackError(`the EA gate refused the release contents in ${dir}:\n${out || err.message}`);
  }
}

/** Builds one archive from its plan. Returns what the release index needs. */
async function buildArchive(
  plan: ArchivePlan,
  ctx: { src: string; out: string; index: ContentIndexV0; raw: Buffer; game: string; version: string; engine: string; license: Provenance['license']; licenseBytes: Buffer; gate: string; requireFingerprint: boolean; log: (l: string) => void },
): Promise<ReleaseArchive> {
  const stage = join(ctx.out, STAGE, plan.name);
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  try {
    const entries: ProvenanceEntry[] = [];
    const sources: TarSource[] = [];
    const addStaged = async (name: string, bytes: number, sha256: string): Promise<void> => {
      entries.push({ path: name, sha256, size: bytes });
      sources.push({ name, from: join(stage, ...name.split('/')), size: bytes });
    };

    await writeFileAt(join(stage, LICENSE_FILE), ctx.licenseBytes);
    await addStaged(LICENSE_FILE, ctx.licenseBytes.length, sha256Bytes(ctx.licenseBytes));
    if (plan.role === 'index') {
      const report = join(ctx.src, 'report.json');
      const reportBytes = await readOptional(report);
      if (reportBytes !== null) {
        await writeFileAt(join(stage, 'report.json'), reportBytes);
        await addStaged('report.json', reportBytes.length, sha256Bytes(reportBytes));
      }
      await writeFileAt(join(stage, RELEASE_INDEX), ctx.raw);
      await addStaged(RELEASE_INDEX, ctx.raw.length, sha256Bytes(ctx.raw));
    }
    for (const blob of plan.blobs) {
      const from = join(ctx.src, 'c', blob.hash);
      const { sha256, bytes } = await sha256File(from).catch((e: NodeJS.ErrnoException) => {
        throw new PackError(`${blob.hash}: cannot read ${from} (${e.code ?? e.message})`);
      });
      if (bytes !== blob.size) throw new PackError(`${blob.hash}: ${bytes} bytes on disk, the index says ${blob.size}`);
      if (sha256 !== blob.hash) throw new PackError(`${blob.hash}: the bytes hash to ${sha256}, not to the name. Refusing to ship this blob`);
      await stageFile(from, join(stage, 'c', blob.hash));
      await addStaged(`c/${blob.hash}`, bytes, blob.hash);
    }

    const provenance: Provenance = {
      schema: ARCHIVE_SCHEMA,
      game: ctx.game,
      version: ctx.version,
      engine: ctx.engine,
      archive: plan.name,
      role: plan.role,
      pack: plan.pack,
      license: ctx.license,
      entries,
    };
    const provBytes = Buffer.from(`${JSON.stringify(provenance, null, 2)}\n`);
    await writeFileAt(join(stage, PROVENANCE), provBytes);

    await runGate(ctx.gate, stage, ctx.requireFingerprint, ctx.log);

    const partPath = join(ctx.out, `${plan.name}.part`);
    const finalPath = join(ctx.out, plan.name);
    const written = await writeTar(partPath, [{ name: PROVENANCE, from: join(stage, PROVENANCE), size: provBytes.length }, ...sources]);
    if (written.bytes >= ARCHIVE_HARD_LIMIT_BYTES) {
      await rm(partPath, { force: true });
      throw new PackError(`${plan.name} is ${written.bytes} bytes, at or over the 2 GiB limit`);
    }
    await rename(partPath, finalPath);
    return { name: plan.name, role: plan.role, pack: plan.pack, bytes: written.bytes, sha256: written.sha256, files: entries.length };
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

async function writeFileAt(path: string, bytes: Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
}

/** Writes the release into `out` and returns its index. Throws PackError on the first archive that fails a check; nothing it wrote is then final. */
export async function buildAssetRelease(opts: PackOptions): Promise<ReleaseIndex> {
  const log = opts.log ?? (() => {});
  const src = resolve(opts.src);
  const out = resolve(opts.out);
  if (out === src || out.startsWith(src + sep)) throw new PackError(`--out ${out} is inside the source ${src}`);
  if (!isAbsolute(opts.gate)) throw new PackError('the gate path must be absolute');
  const { index, raw } = await readIndex(src);
  const game = index.game;
  const version = index.version;
  const plans = planArchives(index, opts.maxPayloadBytes ?? ARCHIVE_PAYLOAD_BYTES);

  const bundled = opts.licenseFile === null ? null : await readOptional(opts.licenseFile);
  const license: Provenance['license'] = bundled === null ? { file: LICENSE_FILE, source: 'placeholder' } : { file: LICENSE_FILE, source: 'repository' };
  if (bundled === null) log(`${LICENSE_FILE} is not in the repository: shipping the placeholder text (see the release index)`);
  const licenseBytes = bundled ?? Buffer.from(LICENSE_PLACEHOLDER);

  await prepareOut(out);
  const archives: ReleaseArchive[] = [];
  const ctx = { src, out, index, raw, game, version, engine: index.engine, license, licenseBytes, gate: opts.gate, requireFingerprint: opts.requireFingerprint ?? true, log };
  for (const plan of plans) {
    const t0 = Date.now();
    const a = await buildArchive(plan, ctx);
    archives.push(a);
    log(`${a.name}: ${a.files} files, ${a.bytes} bytes, sha256 ${a.sha256.slice(0, 12)}… (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }

  const packs: Record<string, string[]> = {};
  for (const name of Object.keys(index.packs).sort()) packs[name] = archives.filter((a) => a.pack === name).map((a) => a.name);
  const release: ReleaseIndex = { schema: RELEASE_SCHEMA, game, version, engine: index.engine, license, packs, archives };
  await writeFile(join(out, RELEASE_INDEX), `${JSON.stringify(release, null, 2)}\n`);
  await writeFile(join(out, SHA256SUMS), archives.map((a) => `${a.sha256}  ${a.name}\n`).join(''));
  await rm(join(out, STAGE), { recursive: true, force: true });
  log(`release ${version}: ${archives.length} archives, ${archives.reduce((n, a) => n + a.bytes, 0)} bytes in ${out}`);
  return release;
}
