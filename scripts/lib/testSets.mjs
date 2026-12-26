// The fast set and the gate set of the test suite. One list (`tests/slow-tests.txt`) names the slow files; every other test file is fast.
// `vitest.config.ts` and `scripts/test-full.mjs` both take their file lists from `partition` below, so the two sets are disjoint and their
// union is every test file by construction, and `tests/release/testSets.test.ts` checks the list against the disk.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** The files Vitest runs as tests (also the config's `include`). */
export const TEST_INCLUDE = ['packages/*/tests/**/*.test.ts', 'apps/*/tests/**/*.test.ts', 'tools/*/tests/**/*.test.ts', 'tests/**/*.test.ts'];

export const SLOW_LIST = 'tests/slow-tests.txt';

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

/** A glob (`*` inside one directory, `**` across directories, `?` one character) as an anchored regular expression. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** Every test file under `root`, as sorted posix paths relative to it. */
export function listTestFiles(root, include = TEST_INCLUDE) {
  const matchers = include.map(globToRegExp);
  const found = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(join(dir, e.name));
      } else if (e.isFile()) {
        const rel = relative(root, join(dir, e.name)).split(sep).join('/');
        if (matchers.some((m) => m.test(rel))) found.push(rel);
      }
    }
  };
  walk(root);
  return found.sort();
}

/** The entries of a slow list: its non-blank lines that are not `#` comments. */
export function parseSlowList(text) {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'));
}

/** Splits `files` into the slow ones (matching an entry) and the fast rest, and names the entries that match no file. */
export function partition(files, entries) {
  const matchers = entries.map((e) => ({ entry: e, re: globToRegExp(e), hits: 0 }));
  const gate = [];
  const fast = [];
  for (const f of files) {
    let slow = false;
    for (const m of matchers) {
      if (m.re.test(f)) {
        m.hits++;
        slow = true;
      }
    }
    (slow ? gate : fast).push(f);
  }
  return { fast, gate, unmatched: matchers.filter((m) => m.hits === 0).map((m) => m.entry) };
}

/** The sets for the checkout at `root`. */
export function loadSets(root) {
  return partition(listTestFiles(root), parseSlowList(readFileSync(join(root, SLOW_LIST), 'utf8')));
}

/** Seconds of test time a file took in a Vitest JSON report: the larger of its start-to-end span and its tests' own durations added up. */
export function fileSeconds(result) {
  const span = (result.endTime ?? 0) - (result.startTime ?? 0);
  const own = (result.assertionResults ?? []).reduce((s, a) => s + (a.duration ?? 0), 0);
  return Math.max(span, own) / 1000;
}

/** Files at or over `thresholdSeconds` in a Vitest JSON report, slowest first, as `{ file, seconds }` with `file` relative to `root`. */
export function slowFiles(report, thresholdSeconds, root) {
  return (report.testResults ?? [])
    .map((r) => ({ file: relative(root, r.name).split(sep).join('/'), seconds: fileSeconds(r) }))
    .filter((r) => r.seconds >= thresholdSeconds)
    .sort((a, b) => b.seconds - a.seconds || a.file.localeCompare(b.file));
}

/** The threshold in seconds: `TEST_SLOW_SECONDS` if it is a positive number, else 20. */
export function thresholdSeconds(env = process.env) {
  const n = Number(env.TEST_SLOW_SECONDS);
  return Number.isFinite(n) && n > 0 ? n : 20;
}
