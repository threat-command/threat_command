#!/usr/bin/env node
// Regenerates release/provenance.json and docs/release/provenance-open.md from the pack metadata (R3).
//   node scripts/release/gen-provenance.mjs          write both files
//   node scripts/release/gen-provenance.mjs --check  fail if either is stale or a tracked binary has no entry
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFull, openReport, toPublic, resolveFiles, trackedBinaries } from './lib/provenance.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const MANIFEST = 'release/provenance.json';
export const REPORT = 'docs/release/provenance-open.md';

const files = trackedBinaries(root);
const full = buildFull(root);
const manifest = toPublic(full);
const json = JSON.stringify(manifest, null, 1) + '\n';
const report = openReport(full, files) + '\n';

const r = resolveFiles(files, manifest);
const internal = resolveFiles(files, full, { reasons: true }).invalid;
const problems = [
  ...r.unmatched.map((f) => `no entry: ${f}`),
  ...r.multiple.map((m) => `several entries: ${m}`),
  ...r.invalid,
  ...internal,
  ...r.unused.map((id) => `entry matches no tracked file: ${id}`),
];

if (process.argv.includes('--check')) {
  const stale = [];
  for (const [p, want] of [[MANIFEST, json], [REPORT, report]]) {
    let have = '';
    try { have = readFileSync(join(root, p), 'utf8'); } catch { /* missing */ }
    if (have !== want) stale.push(`${p} is stale; run node scripts/release/gen-provenance.mjs`);
  }
  problems.push(...stale);
  if (problems.length) { console.error(problems.slice(0, 40).join('\n')); process.exit(1); }
  console.log(`provenance ok: ${files.length} binaries, ${manifest.entries.length} entries`);
} else {
  mkdirSync(join(root, 'docs/release'), { recursive: true });
  writeFileSync(join(root, MANIFEST), json);
  writeFileSync(join(root, REPORT), report);
  console.log(`wrote ${MANIFEST} (${manifest.entries.length} entries) and ${REPORT}; ${files.length} binaries`);
  if (problems.length) { console.error(problems.slice(0, 40).join('\n')); process.exit(1); }
}
