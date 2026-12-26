// check-private: nothing that marks a file as the owner's private working tree may appear in a public tree.
//
// Three kinds of marker (docs/plans/release-prep.md section 5):
//   - pattern markers in file content: home-directory paths, fleet hosts in URL or ssh positions,
//     AI co-author and attribution lines; the owner's first name, in text files (the public name is solar.io);
//   - digest markers: the tailnet name, the Infisical project id and a personal email, held as
//     SHA-256 digests in private-markers.json so the plaintext is not in the public tree;
//   - harness files by name: AGENTS.md, CLAUDE.md, LAST_CHAT.md, TASKS.md, PROJECT_STATUS.md, .claude/.
//
// Plain words are not markers. "pilot" is allowed, and a host name only counts in URL or ssh positions.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { treeEntries } from './source.mjs';

export const NAME = 'private';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MARKERS_PATH = join(HERE, '..', 'private-markers.json');

const HARNESS_FILES = new Set(['AGENTS.md', 'CLAUDE.md', 'LAST_CHAT.md', 'TASKS.md', 'PROJECT_STATUS.md']);

// Pattern markers, matched against file content. Built so this file does not match its own patterns.
export const PATTERN_MARKERS = [
  { rule: 'home-path', re: /\/Users\/[A-Za-z0-9._-]+/g },
  { rule: 'home-path', re: /~\/(?:software_development|MEGA)\b/g },
  { rule: 'home-path', re: /\bsoftware_development\//g },
  { rule: 'home-path', re: /\bMEGA\/shared_files\b/g },
  {
    rule: 'fleet-host',
    re: /(?:https?:\/\/|\b(?:ssh|scp|rsync|sftp)\b[^\n]*?\s|\b[\w.-]+@)(?:hoth|bespin|aeryn|crichton|pilot|kamino)\b/gi,
  },
  { rule: 'fleet-host', re: /\b(?:hoth|bespin|aeryn|crichton|pilot|kamino):\/?[\w.~-]/g },
  { rule: 'attribution', re: /co[-_ ]?authored[-_ ]?by:/gi },
  { rule: 'attribution', re: /noreply@anthropic\.com/gi },
  { rule: 'owner-name', re: /\bS[a]m\b/g, textOnly: true }, // case matters: SAM is a missile site
  { rule: 'attribution', re: /generated (?:with|by) (?:\[?claude|anthropic)/gi },
];

// Digest markers catch accidental leaks, not an adversary. The digests are unsalted SHA-256 of a
// short, guessable value (a tailnet word, a project id, an email), so anyone who can read the repo
// can test a candidate against them. They stop a private value from being pasted into a public
// tree by mistake; they do not hide it from someone looking for it.
// Digest markers: which token shape each kind is extracted with (lowercased text).
const TOKEN_SHAPES = {
  word: /[a-z0-9]{6,}/g,
  uuid: /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
  email: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g,
};

export async function loadMarkers(path = MARKERS_PATH) {
  const json = JSON.parse(await readFile(path, 'utf8'));
  if (!Array.isArray(json.markers)) throw new Error(`${path}: no markers array`);
  for (const m of json.markers) {
    if (!TOKEN_SHAPES[m.token]) throw new Error(`${path}: unknown token shape ${m.token}`);
    if (!/^[0-9a-f]{64}$/.test(m.sha256)) throw new Error(`${path}: ${m.kind} is not a SHA-256 digest`);
  }
  return json.markers;
}

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

function snippet(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 80 ? `${t.slice(0, 77)}...` : t;
}

/**
 * @param {string} root a directory tree
 * @param {{ markers?: Array<{kind:string, token:string, sha256:string}> }} opts
 */
export async function checkPrivate(root, { markers = null } = {}) {
  const digests = new Map(); // token shape -> Map(digest -> kind)
  for (const m of markers ?? (await loadMarkers())) {
    if (!digests.has(m.token)) digests.set(m.token, new Map());
    digests.get(m.token).set(m.sha256, m.kind);
  }

  const findings = [];
  let files = 0;
  const hashCache = new Map();
  for await (const e of treeEntries(root)) {
    files++;
    if (e.symlink || e.refused) continue; // reported by check-no-ea-data
    const base = e.path.split('/').pop();
    const segments = e.path.split('/');
    if (HARNESS_FILES.has(base) || segments.includes('.claude') || base.startsWith('.claude-skip')) {
      findings.push({ path: e.path, rule: 'harness-file', detail: 'agent harness file' });
    }

    const text = (await e.read()).toString('latin1');
    for (const { rule, re, textOnly } of PATTERN_MARKERS) {
      if (textOnly && text.includes('\0')) continue; // a short word turns up in compressed bytes by chance
      re.lastIndex = 0;
      for (const m of text.matchAll(re)) {
        findings.push({ path: e.path, rule, detail: snippet(m[0]) });
      }
    }

    const lower = text.toLowerCase();
    for (const [token, shape] of Object.entries(TOKEN_SHAPES)) {
      const known = digests.get(token);
      if (!known || known.size === 0) continue;
      let hitKind = null;
      for (const m of lower.matchAll(shape)) {
        const t = m[0];
        let h = hashCache.get(t);
        if (h === undefined) {
          h = sha256(t);
          hashCache.set(t, h);
        }
        if (known.has(h)) {
          hitKind = known.get(h);
          break;
        }
      }
      // The value is not printed: it is the private part.
      if (hitKind) findings.push({ path: e.path, rule: hitKind, detail: 'matches a private marker digest' });
    }
  }

  return { name: NAME, status: findings.length > 0 ? 'fail' : 'pass', files, findings, warnings: [] };
}
