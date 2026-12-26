// The copy detector (docs/plans/two-paths.md 5.4): looks at the folder the player handed over and says, in plain words, whether it can be installed from. It reads names and
// sizes, the BIG headers and directory tables of the planned archives, and the whole of the small INI archive when it must compare it with the stock hash. It never opens
// executables, DLLs, movies or the launcher, and it writes nothing. This file and its neighbours are the only code that knows what a Zero Hour folder looks like.
import { BigFormatError, readBigIndex } from '@threat-command/formats';
import type { DataDirectory, ImportProfile } from '../contracts';
import { dirHashOf, findKnown, knownKey, logicalArchiveName, sha256Hex } from './knownInstalls';
import { planLoadOrder } from './loadOrder';
import { findBaseDirectory } from './openGameData';
import { missingSlots, resolveRequirements } from './requirements';
import type { GameManifestLike, MissingSlot } from './requirements';

export interface DetectMessage {
  /** `block` stops the install; `ask` needs more from the player (the base game); `warn` continues; `info` is a note in the report */
  level: 'block' | 'ask' | 'warn' | 'info';
  code: string;
  text: string;
}

export interface DetectReport {
  /** `ready` (continue, possibly with warnings), `blocked`, or `needs-base` (Zero Hour is here, the original Generals files are not) */
  verdict: 'ready' | 'blocked' | 'needs-base';
  messages: DetectMessage[];
  /** `modded` when the INI archive is not the stock one and no stock backup exists; the importer still plans the stock profile */
  profile: 'stock' | 'modded';
  /** id of the known edition the archives matched, or null */
  edition: string | null;
  language: string;
  /** files of the Zero Hour folder and of the base folder, as listed */
  zhFiles: string[];
  baseFiles: string[];
  /** mod archives that are ignored */
  modArchives: string[];
  /** `X.big.stock.bak` files used in place of an edited `X.big` */
  stockBakUsed: string[];
  /** planned archives that did not parse */
  corrupt: { file: string; dir: 'zh' | 'base'; error: string; critical: boolean }[];
  /** slots the copy cannot fill (critical ones also appear as a `block` message) */
  missing: MissingSlot[];
  /** the base directory the detector settled on (found inside the Zero Hour folder, or the one handed in) */
  base: DataDirectory | null;
}

const BIGISH = /\.big(\.stock\.bak|\.bak)?$/i;
const isBigish = (n: string): boolean => BIGISH.test(n);
const isMod = (n: string): boolean => /^[!0-9]/.test(n) && /\.big$/i.test(n);
/** The Generals base game's archives, which a "Zero Hour only" folder lacks. */
const BASE_MARKERS = ['ini.big', 'w3d.big'];
const CRITICAL = new Set(['inizh.big', 'mapszh.big', 'base:ini.big']);
/** Archives whose bytes are compared with the stock hash in full (small, and the ones a modder edits). */
const HASHED = new Set(['inizh.big', 'patchini.big', 'patchzh.big', 'windowzh.big']);

const quote = (n: string): string => `\`${n}\``;

async function names(dir: DataDirectory | null): Promise<string[]> {
  return dir === null ? [] : (await dir.list()).filter((e) => e.kind === 'file').map((e) => e.name);
}

export interface DetectOptions {
  /** The base game's folder when the player picked it separately (or a flat drop split it out); otherwise it is looked for inside the Zero Hour folder. */
  base?: DataDirectory | null;
  /** The game manifest whose requirements are checked; defaults to the pure Zero Hour one. */
  game?: GameManifestLike;
  /** The known-stock lookup (tests hand in a synthetic table). */
  known?: typeof findKnown;
}

export const ZH_PURE: GameManifestLike = { schema: 'gen.game/0', id: 'zh', layers: [{ install: 'zh', profile: 'stock' }] };

export async function detectInstall(zh: DataDirectory, opts: DetectOptions = {}): Promise<DetectReport> {
  const messages: DetectMessage[] = [];
  const zhAll = await names(zh);
  const report: DetectReport = {
    verdict: 'ready', messages, profile: 'stock', edition: null, language: 'English', zhFiles: zhAll, baseFiles: [], modArchives: [], stockBakUsed: [], corrupt: [], missing: [], base: null,
  };
  const block = (code: string, text: string): DetectReport => { messages.push({ level: 'block', code, text }); report.verdict = 'blocked'; return report; };

  const zhBig = zhAll.filter(isBigish);
  const logical = new Set(zhBig.map(logicalArchiveName));
  if (zhBig.length === 0) return block('not-a-game-folder', 'This folder has no game archives. Pick the folder that contains `INIZH.big`.');
  const hasZh = logical.has('inizh.big');
  if (!hasZh) {
    const looksBase = BASE_MARKERS.every((m) => logical.has(m));
    if (looksBase) return block('base-only', 'This is Command & Conquer Generals. The Zero Hour expansion is needed (its files end in `ZH.big`).');
    return block('not-a-game-folder', 'This folder has no game archives. Pick the folder that contains `INIZH.big`.');
  }

  const base = opts.base !== undefined ? opts.base : await findBaseDirectory(zh);
  report.base = base;
  const baseAll = await names(base);
  report.baseFiles = baseAll;
  if (base === null || !baseAll.map(logicalArchiveName).includes('w3d.big')) {
    messages.push({ level: 'ask', code: 'needs-base', text: 'Zero Hour needs the original Generals files too. Pick the Generals folder.' });
    report.verdict = 'needs-base';
    return report;
  }

  const mods = [...zhAll, ...baseAll].filter(isMod);
  report.modArchives = mods;
  if (mods.length > 0) {
    const shown = mods.slice(0, 3).map(quote).join(', ');
    messages.push({ level: 'warn', code: 'mods-ignored', text: `Ignoring ${mods.length} mod archive${mods.length === 1 ? '' : 's'} (${shown}${mods.length > 3 ? ' …' : ''}).` });
  }

  const plan = planLoadOrder(zhAll, baseAll, { profile: 'stock' as ImportProfile });
  report.stockBakUsed = plan.archives.filter((a) => a.dir === 'zh' && a.substitutedFor !== undefined && /\.stock\.bak$/i.test(a.file)).map((a) => a.file);
  for (const a of plan.archives) {
    if (a.substitutedFor !== undefined && /\.stock\.bak$/i.test(a.file)) {
      messages.push({ level: 'info', code: 'stock-bak', text: `Using ${quote(a.file)}: your ${quote(a.substitutedFor)} has been edited.` });
    }
  }

  // Language: an install whose speech archive is not English is read as English (the importer reads English names today).
  const other = zhAll.map((n) => /^audio([a-z]+)zh\.big$/i.exec(n)?.[1]).find((l) => l !== undefined && l.toLowerCase() !== 'english');
  if (other !== undefined && !logical.has('audioenglishzh.big')) {
    messages.push({ level: 'warn', code: 'language', text: `This copy has ${other} speech instead of English. Text and voices fall back to English names where they are missing.` });
    report.language = other;
  }

  // Open every planned archive: header, table, and every entry inside the file. Hash the ones that decide stock or modded.
  let knownHits = 0;
  let knownMisses = 0;
  let moddedBy: string | null = null;
  for (const a of plan.archives) {
    const dir = a.dir === 'zh' ? zh : (base as DataDirectory);
    const key = knownKey(logicalArchiveName(a.file), a.dir);
    const logicalName = logicalArchiveName(a.file);
    const critical = CRITICAL.has(a.dir === 'base' ? `base:${logicalName}` : logicalName);
    let src;
    try {
      src = await dir.openFile(a.file);
      const index = await readBigIndex(src);
      const known = (opts.known ?? findKnown)(key);
      if (known !== null) {
        if (known.archive.size === src.size && (await dirHashOf(index)) === known.archive.dirHash) {
          knownHits++;
          report.edition = known.edition.id;
        } else if (known.archive.sha256 !== undefined && HASHED.has(logicalName) && a.substitutedFor === undefined) {
          // an archive a modder edits, present without a stock backup: compare the whole file
          const same = known.archive.size === src.size && (await sha256Hex(await src.read(0, src.size))) === known.archive.sha256;
          if (same) knownHits++;
          else { knownMisses++; moddedBy ??= a.file; }
        } else knownMisses++;
      }
    } catch (e) {
      if (!(e instanceof BigFormatError) && !(e instanceof RangeError)) throw e;
      report.corrupt.push({ file: a.file, dir: a.dir, error: e.message, critical });
    }
  }
  for (const c of report.corrupt) {
    const text = c.critical
      ? `${quote(c.file)} is damaged (${c.error}). Copy the game files again and pick the folder.`
      : `${quote(c.file)} is damaged (${c.error}): what it holds shows as stand-ins.`;
    messages.push({ level: c.critical ? 'block' : 'warn', code: 'corrupt-archive', text });
    if (c.critical) report.verdict = 'blocked';
  }
  if (moddedBy !== null) {
    report.profile = 'modded';
    messages.push({ level: 'warn', code: 'modded', text: `Your ${quote(moddedBy)} is not the stock file (a mod or an editor changed it). Unit stats may differ from the original.` });
  } else if (knownHits === 0 && knownMisses > 0) {
    messages.push({ level: 'warn', code: 'unknown-edition', text: 'This copy does not match a known edition of Zero Hour. It may still work; if something looks wrong, tell us which edition you have.' });
  }

  // Requirements: what the game needs from this copy, and what it lacks.
  const plain = (list: readonly string[]): string[] => list.filter((n) => !isMod(n));
  const requirements = resolveRequirements(opts.game ?? ZH_PURE);
  const planned = plan.archives.map((a) => a.file);
  report.missing = missingSlots(
    requirements,
    plain(planned.filter((f, i) => plan.archives[i]?.dir === 'zh')),
    plain(planned.filter((f, i) => plan.archives[i]?.dir === 'base')),
  ).filter((m) => !report.corrupt.some((c) => c.critical && m.missing.some((x) => logicalArchiveName(x.replace(/^base:/, '')) === logicalArchiveName(c.file))));
  for (const m of report.missing) {
    messages.push({ level: m.critical ? 'block' : 'warn', code: 'missing-archive', text: m.message });
    if (m.critical) report.verdict = 'blocked';
  }
  return report;
}

/**
 * Splits the `.big` files of a drop (no folders) into the Zero Hour set and the base game set. Base archives are told by name (`W3D.big`, not `W3DZH.big`);
 * the two names both games use (`Music.big`) go by the known size.
 */
export function classifyDropped(files: readonly { name: string; size: number }[]): { zh: string[]; base: string[] } {
  const zh: string[] = [];
  const base: string[] = [];
  for (const f of files) {
    const name = logicalArchiveName(f.name);
    const z = findKnown(knownKey(name, 'zh'));
    const b = findKnown(knownKey(name, 'base'));
    if (z !== null && b !== null) (b.archive.size === f.size ? base : zh).push(f.name);
    else if (b !== null && z === null) base.push(f.name);
    else if (z === null && b === null && /zh\.big/i.test(f.name) === false && BASE_MARKERS.includes(name)) base.push(f.name);
    else zh.push(f.name);
  }
  return { zh, base };
}
