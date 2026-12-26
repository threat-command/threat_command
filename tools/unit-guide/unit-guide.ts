// `npm run unit-guide [-- --out <file.html>]`: writes the 2050 unit guide, one self-contained HTML page of every buildable unit and building with its
// stats, weapons, abilities, matchups and upgrades, read from the shipped rules. Defaults to solar.io's shared dropbox. Reads the repo, writes only the page.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ICON_DIR, loadGuideData } from './data';
import type { GuideData } from './data';
import { buildGuide, missingEntries } from './model';
import type { Guide, Notes } from './model';
import { renderGuide } from './render';
import type { Assets } from './render';

export const REPO = fileURLToPath(new URL('../..', import.meta.url));
export const DEFAULT_OUT = process.env.GEN_UNIT_GUIDE_OUT?.trim() || join(REPO, '.scratch/unit-guide/2050-units.html');
const FONT_FILE = 'apps/game/src/ui/theme2050/fonts/archivo-latin.woff2';

export const loadNotes = (repo: string): Notes => JSON.parse(readFileSync(join(repo, 'tools/unit-guide/notes.json'), 'utf8')) as Notes;

/** Every icon key the page draws (entries, abilities, upgrades, kits, powers, promotions), so only those are inlined. */
export function iconKeys(guide: Guide): Set<string> {
  const keys = new Set<string>();
  const add = (k: string | null): void => { if (k !== null) keys.add(k); };
  for (const f of guide.factions) {
    for (const e of [...f.units, ...f.structures]) {
      add(e.icon);
      for (const a of e.abilities) add(a.icon);
      for (const u of [...e.upgrades, ...e.kits, ...e.researches]) add(u.icon);
      for (const b of e.builds) add(b.icon);
    }
    for (const u of [...f.upgrades, ...f.kits]) add(u.icon);
    for (const p of f.powers) add(p.icon);
    for (const p of f.promotions) for (const i of p.items) add(i.icon);
  }
  return keys;
}

/** The icons as data URIs, read from docs/skins/2050/<faction>/icon/<slug>.webp at build time; a key with no file on disk is left out (it draws initials). */
export function loadAssets(d: GuideData, guide: Guide, builtFrom: string): Assets & { missingIcons: string[] } {
  const icons = new Map<string, string>();
  const missingIcons: string[] = [];
  for (const key of [...iconKeys(guide)].sort()) {
    const [faction, slug] = key.split('/');
    const file = join(d.repo, ICON_DIR, faction!, 'icon', `${slug}.webp`);
    if (existsSync(file)) icons.set(key, `data:image/webp;base64,${readFileSync(file).toString('base64')}`);
    else missingIcons.push(key);
  }
  const fontFile = join(d.repo, FONT_FILE);
  const font = existsSync(fontFile) ? `data:font/woff2;base64,${readFileSync(fontFile).toString('base64')}` : null;
  return { icons, font, builtFrom, missingIcons };
}

function builtFrom(repo: string): string {
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  try {
    const sha = execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const branch = execFileSync('git', ['-C', repo, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
    return `${branch === 'main' ? 'main' : 'build'} ${sha}, ${date}`;
  } catch {
    return date;
  }
}

/** The page for a checkout, with what it covers. Throws when an entry the rules mark buildable did not make it onto the page. */
export function generate(repo: string): { html: string; entries: number; missingIcons: string[] } {
  const d = loadGuideData(repo);
  const guide = buildGuide(d, loadNotes(repo));
  const missing = missingEntries(guide, d);
  if (missing.length > 0) throw new Error(`unit-guide: ${missing.length} buildable entries are missing from the guide: ${missing.join(', ')}`);
  const assets = loadAssets(d, guide, builtFrom(repo));
  return { html: renderGuide(guide, assets), entries: guide.entryIds.length, missingIcons: assets.missingIcons };
}

function main(argv: string[]): void {
  const i = argv.indexOf('--out');
  const out = resolve(i >= 0 && argv[i + 1] !== undefined ? argv[i + 1]! : DEFAULT_OUT);
  const { html, entries, missingIcons } = generate(REPO);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(`unit-guide: ${entries} entries, ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MB -> ${out}`);
  if (missingIcons.length > 0) console.log(`unit-guide: no icon file for ${missingIcons.length} keys (drawn as initials): ${missingIcons.join(', ')}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
