#!/usr/bin/env node
// Trial export (R4): copies the tracked tree minus release/private-paths.txt into a directory OUTSIDE this repo, then scans the
// copy for the private markers. Nothing is committed, pushed or published. The real export is R8's scripts/release/export.
//   node release/trial-export.mjs <out dir>        (the dir must not exist, or be empty)
// Exits 1 if the markers appear in any path name or file, a tracked symlink is present, or a file could not be scanned.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matcher, parseGlobList } from '../scripts/release/lib/globs.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The private-path rules, as one predicate over a repo-relative path (lib/globs.mjs: a pattern with no "/" matches at any depth, case-insensitively). */
export function loadDenylist(text) {
  return matcher(parseGlobList(text));
}

/** Private markers (docs/plans/release-prep.md section 5). Built from parts so this file does not hold them as one literal. */
export const MARKERS = [
  ['tailnet name', 'tailb3d4' + 'b8'],
  ['home path', '/Users/' + 'sgal' + 'lant'],
  ['MEGA path', '~/' + 'MEGA'],
  ['workspace path', '~/software_' + 'development'],
  ['Infisical project id', '53440' + '4e2-9d94'],
  ['owner name', 'gal' + 'lant'],
];

/** Lower-cases ASCII letters in a copy of the bytes, so one lower-case search matches any case, in UTF-8 and in UTF-16LE alike. */
function fold(buf) {
  const out = Buffer.from(buf);
  for (let i = 0; i < out.length; i++) if (out[i] >= 0x41 && out[i] <= 0x5a) out[i] += 32;
  return out;
}
/** The markers whose text appears in the bytes, as UTF-8 or UTF-16LE, in any case. Every file is searched, media included: GLB, webp and ogg metadata can embed source paths. */
function markersIn(buf) {
  const folded = fold(buf);
  return MARKERS.filter(([, m]) => folded.indexOf(Buffer.from(m.toLowerCase(), 'utf8')) !== -1 || folded.indexOf(Buffer.from(m.toLowerCase(), 'utf16le')) !== -1).map(([n]) => n);
}

/** Why a tracked path must not be written under `dest`, or null if it is safe: absolute, a '..' or '.git' component (any case), or resolving outside dest. */
export function unsafePath(path, dest) {
  const parts = path.split(/[\\/]/);
  if (isAbsolute(path) || path.startsWith('\\') || /^[A-Za-z]:/.test(path)) return 'absolute path';
  if (parts.includes('..')) return "'..' component";
  if (parts.some((c) => c.toLowerCase() === '.git')) return "'.git' component";
  const full = resolve(dest, path);
  if (!full.startsWith(resolve(dest) + sep)) return 'resolves outside the output directory';
  return null;
}

/**
 * Copies the tracked files of `root` that the denylist allows into `dest`, then scans path names and file contents.
 * Returns { copied, skipped, hits, problems }; `hits` are marker findings, `problems` are symlinks or unreadable files. Both empty means clean.
 */
export function runExport(root, dest, denylistText, rev = null) {
  const isPrivate = loadDenylist(denylistText);
  // `ls-files -s -z`: "<mode> <sha> <stage>\t<path>\0"; `ls-tree -r -z <rev>`: "<mode> <type> <sha>\t<path>\0". Mode 120000 is a symlink.
  // With `rev` the files come from that commit's blobs, not the working tree, so uncommitted edits never leak in.
  const listing = rev === null ? ['ls-files', '-s', '-z'] : ['ls-tree', '-r', '-z', rev];
  const entries = execFileSync('git', listing, { cwd: root, maxBuffer: 1 << 28 }).toString('utf8').split('\0').filter(Boolean)
    .map((e) => { const tab = e.indexOf('\t'); const f = e.slice(0, tab).split(' '); return { mode: f[0], blob: rev === null ? null : f[2], path: e.slice(tab + 1) }; })
    .filter((e) => e.mode !== '160000'); // a submodule gitlink is not a file
  const hits = [];
  const problems = [];
  let copied = 0, skipped = 0;
  for (const { mode, blob, path } of entries) {
    if (isPrivate(path)) { skipped++; continue; }
    const unsafe = unsafePath(path, dest);
    if (unsafe !== null) { problems.push(`${path}: ${unsafe}, not exported`); continue; }
    for (const name of markersIn(Buffer.from(path, 'utf8'))) hits.push(`${path}: ${name} (in the path name)`);
    const src = join(root, path);
    if (mode === '120000' || (rev === null && lstatSync(src).isSymbolicLink())) { problems.push(`${path}: tracked symlink, not exported (it could carry a file from outside the repo)`); continue; }
    mkdirSync(dirname(join(dest, path)), { recursive: true });
    if (rev === null) copyFileSync(src, join(dest, path));
    else writeFileSync(join(dest, path), execFileSync('git', ['cat-file', 'blob', blob], { cwd: root, maxBuffer: 1 << 30 }), { mode: mode === '100755' ? 0o755 : 0o644 });
    copied++;
    for (const name of markersIn(readFileSync(join(dest, path)))) hits.push(`${path}: ${name}`);
  }
  return { copied, skipped, hits, problems };
}

function main() {
  const out = process.argv[2];
  if (out === undefined) { console.error('usage: node release/trial-export.mjs <out dir outside the repo>'); process.exit(2); }
  const dest = resolve(out);
  if (dest === ROOT || dest.startsWith(ROOT + sep)) { console.error(`refusing: ${dest} is inside the repo`); process.exit(2); }
  if (existsSync(dest) && readdirSync(dest).length > 0) { console.error(`refusing: ${dest} is not empty`); process.exit(2); }
  mkdirSync(dest, { recursive: true });
  const target = realpathSync(dest);
  if (target === ROOT || target.startsWith(ROOT + sep)) { console.error(`refusing: ${target} is inside the repo`); process.exit(2); }

  const r = runExport(ROOT, target, readFileSync(join(ROOT, 'release/private-paths.txt'), 'utf8'));
  console.log(`copied ${r.copied} files to ${target}; left out ${r.skipped} private paths`);
  for (const h of r.hits) console.log(`MARKER ${h}`);
  for (const p of r.problems) console.log(`PROBLEM ${p}`);
  const bad = r.hits.length + r.problems.length;
  console.log(bad === 0 ? 'markers: 0 hits, 0 problems' : `markers: ${r.hits.length} hits, ${r.problems.length} problems`);
  process.exit(bad === 0 ? 0 : 1);
}

if (process.argv[1] !== undefined && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main();
