// Synthetic fixtures for the release gates. Everything a gate should catch is built here at run time,
// so no test source carries a marker, a signature or a key-shaped string that would trip the gates
// on the export (docs/plans/release-prep.md section 4: fixtures are synthetic).

import { randomBytes } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const SCRIPTS = join(process.cwd(), 'scripts', 'release');

export async function makeDir(prefix = 'tc-release-test-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

export async function removeDir(dir: string): Promise<void> {
  // a git child that has just exited can still hold the folder on Windows (EBUSY): retry
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** Write files (relative path -> content) under dir, creating folders. */
export async function writeTree(dir: string, files: Record<string, string | Buffer>): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(dir, rel);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content);
  }
}

/** A fresh tree with `files`, removed by the returned cleanup. */
export async function tree(files: Record<string, string | Buffer>): Promise<{ dir: string; cleanup: () => Promise<void> }> {
  const dir = await makeDir();
  await writeTree(dir, files);
  return { dir, cleanup: () => removeDir(dir) };
}

export const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Random alphanumeric text, generated per run (never a literal in source). */
export function randomAlnum(n: number): string {
  const bytes = randomBytes(n * 4);
  let out = '';
  for (let i = 0; i < n; i++) out += ALNUM[bytes.readUInt32BE(i * 4) % ALNUM.length];
  return out;
}

/** Random bytes that never start with a signature (first byte 'A'), so only the planted content is flagged. */
export function noise(n: number): Buffer {
  const b = randomBytes(n);
  b[0] = 0x41;
  return b;
}

/**
 * `n` characters of `alphabet` on a fixed walk from `offset`, so none repeats while n <= alphabet.length.
 * Built at run time, never a literal in source. Unlike random text its entropy is the same every run
 * (log2(n) bits a character), so the scanner's entropy floor cannot reject it on an unlucky draw: the
 * old random keys went undetected in a few percent of runs.
 */
export function distinctRun(n: number, alphabet: string, offset = 0): string {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  let step = 7;
  while (gcd(step, alphabet.length) !== 1) step++;
  let out = '';
  for (let i = 0; i < n; i++) out += alphabet[(offset + i * step) % alphabet.length];
  return out;
}

/** A mixed-case key shaped like a generic API key, with a '=' so no identifier shape can match. `variant` gives another value. */
export function syntheticApiKey(variant = 0): string {
  return `${distinctRun(20, ALNUM, variant * 5)}Qz${distinctRun(16, ALNUM, 31 + variant * 5)}=`;
}

/** Concatenate fragments so a marker never appears as one literal in this source. */
export function split(...parts: string[]): string {
  return parts.join('');
}

export function gitIn(dir: string, args: string[]): string {
  return execFileSync('git', ['-C', dir, '-c', 'core.hooksPath=/dev/null', ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'Synthetic', GIT_AUTHOR_EMAIL: 'synthetic@example.invalid', GIT_COMMITTER_NAME: 'Synthetic', GIT_COMMITTER_EMAIL: 'synthetic@example.invalid' },
  });
}

export function haveCommand(cmd: string): boolean {
  const r = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
  return !r.error && r.status === 0;
}

/** Whether the secret gate can run here (betterleaks on PATH, or BETTERLEAKS). */
export function haveBetterleaks(): boolean {
  return haveCommand(process.env.BETTERLEAKS || 'betterleaks');
}

/** Build a BIG archive (the EA container) holding one entry; layout as in the install's archives. */
export function bigArchive(name: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(16);
  header.write('BIGF', 0, 'latin1');
  header.writeUInt32LE(0, 4); // archive size, not checked by the gate
  header.writeUInt32BE(1, 8); // file count
  header.writeUInt32BE(0, 12); // first offset (unused by the reader)
  const entryHead = Buffer.alloc(8);
  const dataOffset = 16 + 8 + name.length + 1;
  entryHead.writeUInt32BE(dataOffset, 0);
  entryHead.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, entryHead, Buffer.from(name + '\0', 'latin1'), payload]);
}
