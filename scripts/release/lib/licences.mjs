// check-licences: every package declares a licence, the licence files exist, and every shipped
// (non-dev) third-party package is on the allowlist with the licence the lockfile records.
//
// Checks (docs/plans/release-prep.md section 3, R1 row):
//   - every package.json (not under node_modules) has a non-empty "license" string;
//   - LICENSE at the root holds the GPL-3.0 text (its version 3 header);
//   - NOTICE exists at the root and is not empty;
//   - package-lock.json exists, and every non-dev package installed from a registry is listed in
//     licence-allowlist.json with the licence the lockfile records for it. Our own packages are
//     exempt only when the lockfile marks them as workspace links (entry.link). A name under our
//     scope is not an exemption: anything installed under it is checked like any other package.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { treeEntries } from './source.mjs';

export const NAME = 'licences';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ALLOWLIST_PATH = join(HERE, '..', 'licence-allowlist.json');

const GPL3_HEADER = ['GNU GENERAL PUBLIC LICENSE', 'Version 3, 29 June 2007'];

export async function loadAllowlist(path = ALLOWLIST_PATH) {
  const json = JSON.parse(await readFile(path, 'utf8'));
  if (!json.runtime || typeof json.runtime !== 'object') throw new Error(`${path}: no runtime map`);
  return json.runtime;
}

/** Package name from a lockfile key such as node_modules/a/node_modules/@scope/b. */
export function packageNameOf(key) {
  const i = key.lastIndexOf('node_modules/');
  return i < 0 ? null : key.slice(i + 'node_modules/'.length);
}

/**
 * @param {string} root a directory tree
 * @param {{ allowlist?: Record<string,string> }} opts
 */
export async function checkLicences(root, { allowlist = null } = {}) {
  const allowed = allowlist ?? (await loadAllowlist());
  const findings = [];
  let files = 0;
  let license = null;
  let notice = null;
  let lockText = null;
  const packageJsons = [];

  for await (const e of treeEntries(root)) {
    files++;
    if (e.symlink || e.refused) continue; // reported by check-no-ea-data
    if (e.path === 'LICENSE') license = await e.read();
    if (e.path === 'NOTICE') notice = await e.read();
    if (e.path === 'package-lock.json') lockText = await e.read();
    const segments = e.path.split('/');
    if (segments[segments.length - 1] === 'package.json' && !segments.includes('node_modules')) {
      packageJsons.push(e.path);
    }
  }

  if (license === null) {
    findings.push({ path: 'LICENSE', rule: 'licence-file', detail: 'LICENSE is missing at the root' });
  } else {
    const text = license.toString('utf8');
    if (!GPL3_HEADER.every((line) => text.includes(line))) {
      findings.push({ path: 'LICENSE', rule: 'licence-file', detail: 'LICENSE does not contain the GPL-3.0 text' });
    }
  }
  if (notice === null) {
    findings.push({ path: 'NOTICE', rule: 'licence-file', detail: 'NOTICE is missing at the root' });
  } else if (notice.length === 0) {
    findings.push({ path: 'NOTICE', rule: 'licence-file', detail: 'NOTICE is empty' });
  }

  for (const path of packageJsons) {
    const text = (await readFileFromTree(root, path)).toString('utf8');
    let pkg;
    try {
      pkg = JSON.parse(text);
    } catch {
      findings.push({ path, rule: 'package-json', detail: 'package.json does not parse' });
      continue;
    }
    if (typeof pkg.license !== 'string' || pkg.license.trim() === '') {
      findings.push({ path, rule: 'package-licence', detail: 'no "license" field' });
    }
  }

  if (lockText === null) {
    findings.push({ path: 'package-lock.json', rule: 'lockfile', detail: 'package-lock.json is missing, so runtime licences cannot be verified' });
  } else {
    let lock;
    try {
      lock = JSON.parse(lockText.toString('utf8'));
    } catch {
      lock = null;
      findings.push({ path: 'package-lock.json', rule: 'lockfile', detail: 'package-lock.json does not parse' });
    }
    if (lock?.packages) {
      for (const [key, entry] of Object.entries(lock.packages)) {
        if (key === '' || entry.dev) continue;
        if (entry.link) continue; // a workspace package of ours, linked into node_modules
        if (!key.includes('node_modules/')) continue; // a workspace root: its licence is checked from its package.json
        const name = packageNameOf(key);
        if (!(name in allowed)) {
          findings.push({ path: 'package-lock.json', rule: 'runtime-dependency', detail: `${name} (${entry.license ?? 'no licence'}) is a shipped dependency that is not on the allowlist` });
          continue;
        }
        if (!entry.license) {
          findings.push({ path: 'package-lock.json', rule: 'runtime-licence', detail: `${name} has no licence in the lockfile` });
        } else if (entry.license !== allowed[name]) {
          findings.push({ path: 'package-lock.json', rule: 'runtime-licence', detail: `${name} is ${entry.license} in the lockfile, allowlist says ${allowed[name]}` });
        }
      }
    }
  }

  return { name: NAME, status: findings.length > 0 ? 'fail' : 'pass', files, findings, warnings: [] };
}

async function readFileFromTree(root, path) {
  return readFile(join(root, path));
}
