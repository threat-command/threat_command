#!/usr/bin/env node
// The suite in two parts (`tests/slow-tests.txt` names the slow files), with load timeouts told apart from real failures. On a busy machine the heavy
// AI and save tests run past their own time limits (`it(..., 120_000)` and the like, which `--testTimeout` does not override) though they pass when
// run on their own. `--set all` (npm run test:full) runs the whole suite once, `--set gate` (npm run test:gate) only the slow files; `--set fast` (npm test) the other files,
// naming those that ran long as candidates for the slow list. Each then re-runs, alone and with two workers, only the files whose failures were all
// timeouts (five tracks testing at once push even short tests past the default limit). Any other failure fails the run straight away.
// Usage: node scripts/test-full.mjs --set fast|gate|all [<extra vitest args>]
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { slowFiles, thresholdSeconds } from './lib/testSets.mjs';

/** `--set <fast|gate|all>` taken out of the arguments; the rest goes to vitest. */
export function parseArgs(argv) {
  const i = argv.indexOf('--set');
  if (i === -1) return { set: 'all', extra: argv };
  const set = argv[i + 1];
  if (set !== 'fast' && set !== 'gate' && set !== 'all') throw new Error(`test-full: --set takes fast, gate or all, not "${set ?? ''}"`);
  return { set, extra: [...argv.slice(0, i), ...argv.slice(i + 2)] };
}

const LABEL = { fast: 'test', gate: 'test:gate', all: 'test:full' };

/** One vitest run with the JSON report written beside the normal output. */
function run(args, out, set) {
  const env = { ...process.env, TC_TEST_SET: set };
  const r = spawnSync('npx', ['vitest', 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${out}`, ...args], { stdio: 'inherit', env });
  try {
    return JSON.parse(readFileSync(out, 'utf8'));
  } catch {
    console.error(`vitest wrote no report (exit ${r.status})`);
    process.exit(r.status || 1);
  }
}

const TIMEOUT = /(Test|Hook) timed out in \d+ms|ETIMEDOUT/;

/** Failing files, split into those whose every failure is a timeout and those with a real failure. */
export function classify(report) {
  const timeoutOnly = [];
  const real = [];
  for (const f of report.testResults ?? []) {
    const failed = (f.assertionResults ?? []).filter((a) => a.status === 'failed');
    const fileError = f.status === 'failed' && failed.length === 0 ? [f.message ?? ''] : [];
    const messages = [...failed.flatMap((a) => a.failureMessages ?? []), ...fileError];
    if (messages.length === 0) continue;
    const file = relative(process.cwd(), f.name);
    if (messages.every((m) => TIMEOUT.test(m))) timeoutOnly.push(file);
    else real.push({ file, tests: failed.map((a) => a.fullName ?? a.title) });
  }
  return { timeoutOnly, real };
}

/** Whether a run vitest itself called failed holds a failure no test owns (an unhandled error, a crashed worker): that fails `test:full` as well. */
export function unownedFailure(report, classified) {
  const errors = report.unhandledErrors?.length ?? 0;
  return errors > 0 || (report.success === false && classified.real.length === 0 && classified.timeoutOnly.length === 0);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { set, extra } = parseArgs(process.argv.slice(2));
  const label = LABEL[set];
  const dir = mkdtempSync(join(tmpdir(), 'tc-test-full-'));
  const first = run(extra, join(dir, 'full.json'), set);
  const classified = classify(first);
  const { timeoutOnly, real } = classified;
  const passed = first.numPassedTests;
  if ((first.testResults ?? []).length === 0 && set !== 'all') {
    console.error(`\n${label}: no test file matched. This run covers only the ${set} files (tests/slow-tests.txt); to run one file whichever set it is in: npx vitest run <path>`);
    process.exit(1);
  }
  if (unownedFailure(first, classified)) {
    console.error(`\n${label}: vitest reported a failure no test owns (an unhandled error or a crashed worker); see the output above.`);
    process.exit(1);
  }
  if (real.length > 0) {
    console.error(`\n${label}: ${real.length} file(s) failed on a result, not a timeout:`);
    for (const r of real) console.error(`  ${r.file}\n${r.tests.map((t) => `    - ${t}`).join('\n')}`);
    process.exit(1);
  }
  if (set === 'fast') {
    const long = slowFiles(first, thresholdSeconds(), process.cwd());
    if (long.length > 0) {
      console.log(`\n${label}: ${long.length} file(s) took ${thresholdSeconds()} s or more of test time; candidates for tests/slow-tests.txt (advice only, set TEST_SLOW_SECONDS to change the threshold):`);
      for (const f of long) console.log(`  ${f.seconds.toFixed(1)} s  ${f.file}`);
    }
  }
  if (timeoutOnly.length === 0) {
    console.log(`\n${label}: ${passed} passed, no failures.`);
    process.exit(0);
  }
  console.log(`\n${label}: ${timeoutOnly.length} file(s) failed only on time limits; re-running them alone:\n  ${timeoutOnly.join('\n  ')}`);
  const again = run(['--maxWorkers=2', ...timeoutOnly], join(dir, 'rerun.json'), set);
  if (again.numFailedTests > 0 || again.success === false || (again.unhandledErrors?.length ?? 0) > 0) {
    console.error(`\n${label}: the re-run still fails (${again.numFailedTests} test(s)); these are real.`);
    process.exit(1);
  }
  console.log(`\n${label}: green. ${passed} passed in the first run; ${timeoutOnly.length} timed-out file(s) passed alone (${again.numPassedTests} tests).`);
}
