import type { LoadPlan, LoadPlanEntry, OpenOptions } from '../contracts';

/*
 * Archive load order (plan section 5.1; Win32BIGFileSystem::init):
 *   the ZH directory's *.big, then the base Generals directory's *.big. Each pass is sorted with
 *   `compareNoCase` (lowercase, then byte order) and index 0 of the final list wins a path.
 * Only top-level files are considered; the game also walks subdirectories, which Milestone 1
 * does not need (every archive of the install is at the top level).
 */

const BASE_PREFIX = 'base:';
const STOCK_BAK_SUFFIX = '.stock.bak';
const BAK_SUFFIX = '.bak';
/**
 * Window archives the stock profile reads from their plain `.bak` (milestone Look, L-D5). The install's `WindowZH.big` was replaced by the hotkey
 * mod, and `WindowZH.big.bak` is EA's original; `PatchWindow.big` does not exist at all and only its `.bak` does. Lowercase names. An allow-list,
 * not a rule: any other `X.big.bak` stays ignored, because a stray backup is not evidence of which file is stock.
 */
export const STOCK_BAK_ALLOWLIST: readonly string[] = ['windowzh.big', 'patchwindow.big'];

/** ASCII case-insensitive comparison: lowercase both, then compare by code unit. */
export function compareNoCase(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

const isBig = (name: string): boolean => name.toLowerCase().endsWith('.big');
/** Mods name their archives `!Name.big` or `990_Name.big` so they sort before the stock files. */
const isModPrefixed = (name: string): boolean => /^[!0-9]/.test(name);

function planPass(files: readonly string[], dir: 'zh' | 'base', opts: OpenOptions): { entries: LoadPlanEntry[]; excluded: LoadPlan['excluded'] } {
  const entries: LoadPlanEntry[] = [];
  const excluded: LoadPlan['excluded'] = [];
  const byLower = new Map<string, string>();
  for (const f of files) byLower.set(f.toLowerCase(), f);

  for (const file of files.filter(isBig)) {
    if (opts.profile === 'stock') {
      if (isModPrefixed(file)) {
        excluded.push({ file, dir, reason: 'mod-prefix' });
        continue;
      }
      const bak = byLower.get(`${file}${STOCK_BAK_SUFFIX}`.toLowerCase());
      if (bak !== undefined) {
        // solar.io's edited X.big is replaced by the untouched X.big.stock.bak, at X.big's sort position.
        excluded.push({ file, dir, reason: `replaced-by-stock-bak:${bak}` });
        entries.push({ file: bak, dir, sortName: file, substitutedFor: file });
        continue;
      }
      const plainBak = STOCK_BAK_ALLOWLIST.includes(file.toLowerCase()) ? byLower.get(`${file}${BAK_SUFFIX}`.toLowerCase()) : undefined;
      if (plainBak !== undefined) {
        excluded.push({ file, dir, reason: `replaced-by-bak:${plainBak}` });
        entries.push({ file: plainBak, dir, sortName: file, substitutedFor: file });
        continue;
      }
    }
    entries.push({ file, dir, sortName: file });
  }
  if (opts.profile === 'stock') {
    // A listed archive that the install lacks but whose `.bak` it kept (PatchWindow.big.bak) is added at the sort position of the missing `X.big`.
    const have = new Set(files.map((f) => f.toLowerCase()));
    for (const name of STOCK_BAK_ALLOWLIST) {
      const bak = byLower.get(`${name}${BAK_SUFFIX}`);
      if (!have.has(name) && bak !== undefined) entries.push({ file: bak, dir, sortName: bak.slice(0, -BAK_SUFFIX.length), addedFromBak: true });
    }
  }
  entries.sort((a, b) => compareNoCase(a.sortName, b.sortName) || compareNoCase(a.file, b.file));
  return { entries, excluded };
}

/**
 * Computes the archive priority order. `zhFiles`/`baseFiles` are the file names found directly in
 * the two directories. Throws on an `explicitArchives` name that does not exist.
 */
export function planLoadOrder(zhFiles: readonly string[], baseFiles: readonly string[], opts: OpenOptions): LoadPlan {
  if (opts.explicitArchives) {
    const archives: LoadPlanEntry[] = opts.explicitArchives.map((requested) => {
      const isBase = requested.toLowerCase().startsWith(BASE_PREFIX);
      const name = isBase ? requested.slice(BASE_PREFIX.length) : requested;
      const pool = isBase ? baseFiles : zhFiles;
      const found = pool.find((f) => f.toLowerCase() === name.toLowerCase());
      if (found === undefined) {
        throw new Error(`explicit archive not found in the ${isBase ? 'base' : 'Zero Hour'} directory: ${requested}`);
      }
      return { file: found, dir: isBase ? 'base' : 'zh', sortName: found };
    });
    return { archives, excluded: [] };
  }

  const zh = planPass(zhFiles, 'zh', opts);
  const base = planPass(baseFiles, 'base', opts);
  return { archives: [...zh.entries, ...base.entries], excluded: [...zh.excluded, ...base.excluded] };
}
