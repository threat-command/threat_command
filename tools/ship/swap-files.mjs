#!/usr/bin/env node
// swap-files.mjs <release dir> <files dir> <new version> [--write]
// Replaces single files of a built release, in place, where `ship build --base` would have to ship their whole packs again. <files dir> holds the new files under their pack paths
// (`anims/tick.glb`); each must already be in exactly one pack of the release. Only new things are written: the blobs under c/, indexes/<new version>.json and, last and in one move, index.json; the
// index it replaces is kept as index.json.bak-<its version>. Without --write it only says what it would do. To go back, copy that backup over index.json.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const args = process.argv.slice(2), write = args.includes('--write');
const [release, files, version] = args.filter((a) => a !== '--write');
if (!release || !files || !version) { console.error('usage: swap-files.mjs <release dir> <files dir> <new version> [--write]'); process.exit(2); }
const fail = (why) => { console.error(`swap-files: ${why}`); process.exit(1); };

const at = join(release, 'index.json'), index = JSON.parse(readFileSync(at, 'utf8')), was = index.version;
if (index.schema !== 'gen.content-index/0') fail(`${at} is not a content index`);
if (!/^[\w.-]+$/.test(version)) fail(`not a version: ${version}`);
if (version === was || existsSync(join(release, 'indexes', `${version}.json`))) fail(`version ${version} is already there`);

const swaps = readdirSync(files, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => {
  const from = join(e.parentPath, e.name), path = relative(files, from).split(sep).join('/'), bytes = readFileSync(from);
  const holders = Object.entries(index.packs).filter(([, pack]) => pack[path] !== undefined);
  if (holders.length !== 1) fail(`${path} is in ${holders.length} packs of ${was}, not 1`);
  return { pack: holders[0][0], path, bytes, entry: holders[0][1][path], hash: createHash('sha256').update(bytes).digest('hex') };
});
if (swaps.length === 0) fail(`no files under ${files}`);
for (const s of swaps) {
  console.log(`${s.pack} ${s.path}: ${s.entry.size} -> ${s.bytes.length} bytes, ${s.entry.hash.slice(0, 12)} -> ${s.hash.slice(0, 12)}${s.hash === s.entry.hash ? ' (the same file)' : ''}`);
  const group = index.groups[s.entry.group];
  if (group !== undefined) group.bytes += s.bytes.length - s.entry.size;
  s.entry.hash = s.hash; s.entry.size = s.bytes.length;
}
index.version = version;
if (!write) { console.log(`dry run: ${was} -> ${version}, ${swaps.length} files; add --write to do it`); process.exit(0); }

for (const s of swaps) { const blob = join(release, 'c', s.hash); if (!existsSync(blob)) writeFileSync(blob, s.bytes); }
const text = JSON.stringify(index, null, 2) + '\n';
mkdirSync(join(release, 'indexes'), { recursive: true });
writeFileSync(join(release, 'indexes', `${version}.json`), text);
copyFileSync(at, `${at}.bak-${was}`);
writeFileSync(`${at}.new`, text);
renameSync(`${at}.new`, at);
console.log(`${release}: ${was} -> ${version}, ${swaps.length} files`);
