#!/usr/bin/env node
// The files at or over a time threshold in a Vitest JSON report, printed in `tests/slow-tests.txt` form, to refresh the list from a measured run.
// Usage: npm run test:slowlist -- <report.json> [--threshold <seconds>]   (default 20 s; a report comes from
//        `npx vitest run --reporter=json --outputFile.json=report.json`). The list goes to stdout, the timings to stderr.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { slowFiles } from './lib/testSets.mjs';

/** The slow-list text for a report: one comment line, then the files by path. */
export function formatSlowList(report, threshold, root) {
  const files = slowFiles(report, threshold, root);
  const lines = [`# Measured: ${files.length} file(s) at or over ${threshold} s of test time in one run`, ...files.map((f) => f.file).sort()];
  return { text: `${lines.join('\n')}\n`, files };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const t = args.indexOf('--threshold');
  const threshold = t === -1 ? 20 : Number(args[t + 1]);
  const rest = t === -1 ? args : [...args.slice(0, t), ...args.slice(t + 2)];
  if (rest.length !== 1 || !(threshold > 0)) {
    console.error('usage: slow-list.mjs <vitest-json-report> [--threshold <seconds>]');
    process.exit(2);
  }
  const { text, files } = formatSlowList(JSON.parse(readFileSync(rest[0], 'utf8')), threshold, process.cwd());
  for (const f of files) console.error(`${f.seconds.toFixed(1).padStart(8)} s  ${f.file}`);
  process.stdout.write(text);
}
