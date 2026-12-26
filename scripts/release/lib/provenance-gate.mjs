// check-provenance: over an export tree, every binary asset has an entry in release/provenance.json, and no
// shipped file sits under an entry whose status is "open" (or "private", which means it should not be here).
// "pending" entries print a loud warning list but do not fail, so a dry run can go on while checks finish.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { treeEntries } from './source.mjs';
import { BINARY_RE, resolveFiles } from './provenance.mjs';

export const NAME = 'provenance';

// The manifest is the gate's own (this repo's release/provenance.json), never one found in the tree
// being checked: a tree must not be able to vouch for its own assets. A missing manifest is an error
// (exit 2), not a clean result.
export const MANIFEST_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'release', 'provenance.json');

export async function checkProvenance(dir, manifestPath = MANIFEST_PATH) {
  const findings = [];
  const warnings = [];
  const files = [];
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  for await (const e of treeEntries(dir)) {
    if (e.symlink || e.refused) continue; // reported by check-no-ea-data
    // a known binary extension, or any file with a NUL byte: an unknown binary type must not skip the check
    if (BINARY_RE.test(e.path) || (await e.read()).includes(0)) files.push(e.path);
  }
  const done = () => ({ name: NAME, status: findings.length ? 'fail' : 'pass', findings, warnings, files: files.length });
  const r = resolveFiles(files, manifest);
  for (const f of r.unmatched) findings.push({ path: f, rule: 'no-entry', detail: 'binary asset with no provenance entry' });
  for (const m of r.multiple) findings.push({ path: m.split(' -> ')[0], rule: 'several-entries', detail: m });
  for (const m of r.invalid) findings.push({ path: 'release/provenance.json', rule: 'bad-entry', detail: m });
  const count = new Map();
  for (const e of r.resolved.values()) count.set(e, (count.get(e) ?? 0) + 1);
  for (const [e, n] of count) {
    if (e.status === 'open') findings.push({ path: (e.globs ?? e.paths)[0], rule: 'open-provenance', detail: `${e.id}: ${n} shipped files with unresolved provenance` });
    else if (e.status === 'private') findings.push({ path: (e.globs ?? e.paths)[0], rule: 'private-shipped', detail: `${e.id}: ${n} files marked private are in the export` });
  }
  const pending = [...count].filter(([e]) => e.status === 'pending');
  if (pending.length) {
    warnings.push(`provenance: ${pending.length} entries still pending a check (${pending.reduce((a, [, n]) => a + n, 0)} files): ${pending.map(([e, n]) => `${e.id} (${n})`).join(', ')}`);
  }
  return done();
}
