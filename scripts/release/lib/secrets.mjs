// check-secrets: betterleaks over a release tree, or over a git history, with this repo's config.
//
// The config is always passed with --config, so a scanned tree cannot bring its own rules. The
// flags below stop the tree from suppressing findings on its own terms: --ignore-gitleaks-allow
// (inline "gitleaks:allow" comments) and an ignore path pointing at an empty scratch directory, so a planted
// .gitleaksignore beside the gate is not read. betterleaks also reads an ignore file at the scan root
// whatever that path says, so a tree that carries one fails the gate (suppressionFindings). Findings are reported by rule, path and line only. The secret is never printed.

import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { treeEntries } from './source.mjs';

export const NAME = 'secrets';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CONFIG_PATH = join(HERE, '..', 'betterleaks.toml');

function betterleaksBinary() {
  return process.env.BETTERLEAKS || 'betterleaks';
}

function run(cmd, args) {
  return new Promise((resolvePromise, reject) => {
    // Windows can only start a .cmd/.bat wrapper through cmd.exe, which reads metacharacters in arguments (a --rev is caller text).
    const shell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
    if (shell && args.some((a) => /[&|<>^"%!]/.test(a))) return reject(new Error(`refusing to pass shell metacharacters to ${cmd}; point BETTERLEAKS at an .exe`));
    // nosemgrep: javascript.lang.security.audit.spawn-shell-true.spawn-shell-true -- only for that wrapper, arguments checked above
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], shell });
    let stderr = '';
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', (err) => reject(new Error(`cannot run ${cmd}: ${err.message}. Install betterleaks (brew install betterleaks) or set BETTERLEAKS.`)));
    child.on('close', (code) => resolvePromise({ code, stderr }));
  });
}

async function scan(subcommandArgs) {
  const dir = await mkdtemp(join(tmpdir(), 'tc-secrets-'));
  const report = join(dir, 'report.json');
  try {
    const args = [
      ...subcommandArgs,
      '--config', CONFIG_PATH,
      '--gitleaks-ignore-path', dir, // an empty scratch dir: no ignore file beside the gate is read
      '--ignore-gitleaks-allow',
      '--exit-code', '0',
      '--no-banner',
      '--no-color',
      '--log-level', 'error',
      '--redact',
      '-f', 'json',
      '-r', report,
    ];
    const { code, stderr } = await run(betterleaksBinary(), args);
    // Anything but a clean exit is a failed scan, whatever the report says: no findings is a result
    // only when betterleaks finished and says so.
    if (code !== 0) throw new Error(`betterleaks exited ${code}, so the scan did not complete: ${stderr.trim()}`);
    let text;
    try {
      text = await readFile(report, 'utf8');
    } catch {
      throw new Error(`betterleaks wrote no report (exit 0): ${stderr.trim()}`);
    }
    let findings;
    try {
      findings = JSON.parse(text);
    } catch {
      throw new Error(`betterleaks report is not JSON (exit 0), so the scan result is unknown: ${stderr.trim()}`);
    }
    if (findings === null) return [];
    if (!Array.isArray(findings)) throw new Error('betterleaks report is neither a list nor null, so the scan result is unknown');
    return findings;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function toHit(f, base = null) {
  let file = f.File || f.Fingerprint || '';
  if (base && file && isAbsolute(file) && file.startsWith(`${base}/`)) file = relative(base, file);
  const where = f.File ? `${file}:${f.StartLine}` : file;
  return { path: where, rule: f.RuleID, detail: f.Commit ? `commit ${f.Commit.slice(0, 12)}` : 'content' };
}

// Files the scanner reads from the scanned directory itself to suppress findings. betterleaks
// honours an ignore file at the scan root whatever --gitleaks-ignore-path says, so a tree that
// carries one fails the gate outright instead of being scanned with findings hidden.
// Matched after NFKC and lower-casing: on a case-insensitive filesystem .GitLeaksIgnore is the same
// file, and APFS also folds Unicode variants (the Kelvin sign U+212A for "k"), which NFKC maps back to ASCII.
const SUPPRESSION_FILES = /^\.(?:gitleaks|betterleaks)(?:ignore|\.toml)$/;
const isSuppressionName = (name) => SUPPRESSION_FILES.test(name.normalize('NFKC').toLowerCase());
const suppressionHit = (path) => ({ path, rule: 'suppression-file', detail: 'a scanner ignore or config file in the tree; remove it' });

async function suppressionFindings(dir) {
  const hits = [];
  for await (const e of treeEntries(dir)) {
    if (isSuppressionName(e.path.split('/').pop())) hits.push(suppressionHit(e.path));
    // the prefilter skips only the root's .git; a nested .git (a file or a folder) is refused, so nothing hides behind the name
    if (e.refused === 'nested-git') hits.push({ path: e.path, rule: 'nested-git', detail: 'a .git entry below the root is not scanned as git metadata; remove it' });
  }
  return hits;
}

/** Scan the files of a directory tree (the export tree, or a checkout). */
export async function checkSecretsDir(dir) {
  const base = resolve(dir);
  const findings = [...(await suppressionFindings(base)), ...(await scan(['dir', base])).map((f) => toHit(f, base))];
  return { name: NAME, status: findings.length > 0 ? 'fail' : 'pass', findings, warnings: [] };
}

/** Scan every commit reachable from `rev` in a git repository, added lines only. */
export async function checkSecretsHistory(repo, rev = '--all') {
  // a history scan reads the root of the working tree too; only the root is checked here (a checkout can hold node_modules)
  const top = [];
  for (const name of await readdir(resolve(repo))) if (isSuppressionName(name)) top.push(suppressionHit(name));
  const findings = [...top, ...(await scan(['git', repo, `--log-opts=${rev} --diff-merges=first-parent`])).map((f) => toHit(f))];
  return { name: NAME, status: findings.length > 0 ? 'fail' : 'pass', findings, warnings: [] };
}
