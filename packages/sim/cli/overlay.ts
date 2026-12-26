// `npm run overlay -- validate <file>...` and `npm run overlay -- explain <file>... [--packs <dir>] [--pack <name>] [--entry zh.X]` (plan 7.1, docs/formats/overlay.md).
//   validate: the structural issues of `validateOverlay` (no ruleset needed), each with its full path.
//   explain:  applies the files as a stack to a converted pack's ruleset (`<packs>/zh-rules/rules/*.json`) and prints the per-field trace table (base, each overlay's
//             change in stack order, result; the same table the in-game panel draws), the liveness classification of every changed field, and the warnings.
// Exit codes: 0 ok, 1 issues found, 2 usage or I/O error. Reads files only; nothing is written.

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { contentHashOf, baseChangedWarnings, formatOverlayIssues, formatTrace, planStack, rulesetFromFiles } from '@threat-command/sim';
import type { OverlayIssue, OverlayV1, RulesDocs } from '@threat-command/packs/sim';
import { validateOverlay } from '@threat-command/packs/sim';

const USAGE = [
  'usage: npm run overlay -- validate <file>...',
  '       npm run overlay -- explain <file>... [--packs <dir>] [--pack <name>] [--entry <id>]',
].join('\n');

const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers', 'skirmishAi'];

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(resolve(path), 'utf8'));
}

function loadDocs(packs: string, pack: string): RulesDocs | null {
  const dir = join(packs, pack, 'rules');
  if (!existsSync(join(dir, 'objects.json'))) return null;
  const docs: Record<string, { schema: string; entries: unknown[] }> = {};
  for (const kind of KINDS) {
    const f = join(dir, `${kind}.json`);
    if (existsSync(f)) docs[kind] = readJson(f) as { schema: string; entries: unknown[] };
  }
  return docs;
}

const line = (i: OverlayIssue): string => `${i.severity} ${i.code}: ${i.overlay === '' ? '(document)' : i.overlay}${i.patch === null ? '' : ` patch ${i.patch}`}${i.at === undefined ? '' : ` at ${i.at}`}${i.path === undefined ? '' : ` path ${i.path}`}: ${i.message}`;

function main(argv: readonly string[]): number {
  const [command, ...rest] = argv;
  if (command !== 'validate' && command !== 'explain') {
    console.error(command === undefined || command === '--help' || command === '-h' ? USAGE : `unknown command ${command}\n${USAGE}`);
    return command === '--help' || command === '-h' ? 0 : 2;
  }
  const files: string[] = [];
  let packs = process.env.GEN_PACKS ?? 'packs';
  let pack = 'zh-rules';
  let entry: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] as string;
    if (a === '--packs' || a === '--pack' || a === '--entry') {
      const v = rest[++i];
      if (v === undefined) {
        console.error(`${a} needs a value\n${USAGE}`);
        return 2;
      }
      if (a === '--packs') packs = v;
      else if (a === '--pack') pack = v;
      else entry = v;
    } else if (a.startsWith('--')) {
      console.error(`unknown option ${a}\n${USAGE}`);
      return 2;
    } else files.push(a);
  }
  if (files.length === 0) {
    console.error(`no overlay file given\n${USAGE}`);
    return 2;
  }

  const stack: OverlayV1[] = [];
  let bad = 0;
  for (const f of files) {
    let doc: unknown;
    try {
      doc = readJson(f);
    } catch (e) {
      console.error(`cannot read ${f}: ${(e as Error).message}`);
      return 2;
    }
    const issues = validateOverlay(doc);
    for (const i of issues) console.log(`${f}: ${line(i)}`);
    const errors = issues.filter((i) => i.severity === 'error').length;
    if (errors === 0) {
      console.log(`${f}: ok${issues.length > 0 ? ` (${issues.length} warning${issues.length === 1 ? '' : 's'})` : ''}`);
      stack.push(doc as OverlayV1);
    } else bad++;
  }
  if (command === 'validate' || bad > 0) return bad > 0 ? 1 : 0;

  // ---- explain
  const docs = loadDocs(packs, pack);
  if (docs === null) {
    console.error(`pack "${pack}" not found under ${packs} (use --packs <dir>)`);
    return 2;
  }
  const planned = planStack(docs, stack);
  if (!planned.ok) {
    console.log(formatOverlayIssues(planned.errors));
    return 1;
  }
  const { plan } = planned;
  const lines = formatTrace(plan.trace, entry);
  for (const l of lines) console.log(l);
  if (lines.length === 0) console.log(entry === undefined ? '(the stack changes no field)' : `(the stack changes no field of ${entry})`);
  const rows = (name: string, list: readonly { kind: string; entry: string; path: string }[]): void => {
    const shown = list.filter((c) => entry === undefined || c.entry === entry);
    if (shown.length > 0) console.log(`${name}: ${shown.map((c) => `${c.entry} ${c.path === '' ? '(clone)' : c.path}`).join(', ')}`);
  };
  console.log('---');
  rows('live', plan.classification.live);
  rows('newObjects (new units only)', plan.classification.newObjects);
  rows('restart-only (refused by a live apply)', plan.classification.restart);
  const hash = contentHashOf(rulesetFromFiles(docs));
  for (const w of [...plan.warnings, ...baseChangedWarnings(stack, hash)]) console.log(line(w));
  return 0;
}

process.exitCode = main(process.argv.slice(2));
