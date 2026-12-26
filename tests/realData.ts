// Shared lookup for the tests that read a real Zero Hour import (EA data, never committed). Node only; no vitest import, so any package's tests can use it.
//
// Resolution: the first of the test's own env vars that is set (GEN_PACKS, GEN_ZH_SKIN, ...) -> the persistent stock import
// ~/Library/Caches/generals-engine/zh-packs-stock. Never /private/tmp: macOS empties it after a few days.
//
// Make the stock import once (read-only on the install; output stays outside the repo):
//   npm run gen -- import --data "$GEN_ZH_DATA" --out ~/Library/Caches/generals-engine/zh-packs-stock --profile stock --maps official
//
// A suite wires it as `describe.skipIf(real.skip)(...)` plus, inside, `it('the pack is there', () => expect(real.have, real.reason).toBe(true))`:
// absent data skips (and says so on stderr, naming the path and the command); GEN_REAL_REQUIRED=1 turns the skip into that failing assertion.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const STOCK_IMPORT_COMMAND = 'npm run gen -- import --data "$GEN_ZH_DATA" --out ~/Library/Caches/generals-engine/zh-packs-stock --profile stock --maps official';
export const STOCK_PACKS_DIR = join(homedir(), 'Library/Caches/generals-engine/zh-packs-stock');
/** GEN_REAL_REQUIRED=1: a machine that should have the data proves it; missing data fails instead of skipping. */
export const realRequired = (): boolean => process.env.GEN_REAL_REQUIRED === '1';

export interface RealPacks {
  /** Directory resolved (env override, else the stock import). */
  dir: string;
  /** Every needed sub-path exists. */
  have: boolean;
  /** Pass to `describe.skipIf`: data absent and not required. */
  skip: boolean;
  /** Names the missing path and the import command; use as the assertion message. */
  reason: string;
  /** `join(dir, ...parts)`. */
  path(...parts: string[]): string;
}

export interface RealPacksOptions {
  /** What the suite is, for the skip line. */
  label: string;
  /** Sub-paths (relative to the dir) that must exist, e.g. `zh-rules/rules/objects.json`. */
  need: string[];
  /** Env vars that override the directory, first set one wins. Default `['GEN_PACKS']`. */
  env?: string[];
  /** When the env var names a sub-directory of the import itself (GEN_ZH_SKIN -> zh-skin), the default is stock/<sub>. */
  defaultSub?: string;
  /** Import command if the stock import does not cover it. Default: the stock command. */
  importCommand?: string;
}

export function realPacks(o: RealPacksOptions): RealPacks {
  const envName = (o.env ?? ['GEN_PACKS']).find((n) => (process.env[n] ?? '') !== '');
  const dir = envName === undefined ? join(STOCK_PACKS_DIR, o.defaultSub ?? '') : (process.env[envName] as string);
  const missing = o.need.filter((p) => !existsSync(join(dir, p)));
  const have = missing.length === 0;
  const command = o.importCommand ?? STOCK_IMPORT_COMMAND;
  const reason = have ? '' : `no real data for "${o.label}": ${missing.map((m) => join(dir, m)).join(', ')} missing${envName === undefined ? '' : ` (from ${envName})`}. Make it with: ${command}`;
  const skip = !have && !realRequired();
  // Visible skip: vitest prints a test file's stderr with the run, so a silent loss of coverage shows up.
  if (skip) process.stderr.write(`[real-data] SKIPPED ${o.label}: ${reason}\n`);
  return { dir, have, skip, reason, path: (...parts: string[]) => join(dir, ...parts) };
}

// ---- The install-based tests (they read solar.io's Zero Hour folder, read only, not an import) ----
/**
 * Where the install path is remembered on this machine when GEN_ZH_DATA is unset: one line, the Zero Hour folder, in this file under the home directory
 * (outside the repo, so it follows every worktree). Make it once: mkdir -p ~/.config/threat-command && echo "<install folder>" > ~/.config/threat-command/zh-install
 */
export const ZH_INSTALL_FILE = join(homedir(), '.config/threat-command/zh-install');

/** GEN_ZH_DATA, else the folder named in ZH_INSTALL_FILE when that exists, else undefined. */
export function zhInstallDir(): string | undefined {
  const env = process.env.GEN_ZH_DATA;
  if (env !== undefined && env !== '') return env;
  try {
    const dir = readFileSync(ZH_INSTALL_FILE, 'utf8').trim();
    return dir !== '' && existsSync(dir) ? dir : undefined;
  } catch { return undefined; }
}

/** Says (on stderr, which vitest prints with the run) that a suite was skipped for want of the install. */
export function noteInstallSkip(label: string): void {
  process.stderr.write(`[real-data] SKIPPED ${label}: GEN_ZH_DATA is unset and ${ZH_INSTALL_FILE} names no install. Set GEN_ZH_DATA to the Zero Hour folder, or put its path in that file.\n`);
}
