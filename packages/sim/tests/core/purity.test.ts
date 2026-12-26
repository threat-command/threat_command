// Lint-style purity gate for @threat-command/sim (plan 5.5, 5.11; mutation 1 in 14.1). It reads the source TEXT, so it
// catches a forbidden call anywhere in src, including code no scenario executes yet. WP-A adds the behavioural
// half (run every synthetic scenario with the forbidden globals replaced by throwing functions).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative as nodeRelative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

const SRC = fileURLToPath(new URL('../../src', import.meta.url));

/** `Math` members the sim may use: exactly rounded in every engine, or constants. */
const ALLOWED_MATH = new Set(['sqrt', 'floor', 'ceil', 'trunc', 'abs', 'min', 'max', 'sign', 'round', 'fround', 'imul', 'clz32', 'PI', 'E', 'SQRT2']);

const FORBIDDEN: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'Date', re: /\bDate\b/ },
  { name: 'performance', re: /\bperformance\b/ },
  { name: 'timer', re: /\b(setTimeout|setInterval|setImmediate|requestAnimationFrame|requestIdleCallback|queueMicrotask)\b/ },
  { name: 'DOM global', re: /\b(document|window|navigator|localStorage|sessionStorage|Worker|OffscreenCanvas)\b/ },
  { name: 'network/IO global', re: /\b(fetch|XMLHttpRequest|WebSocket|process|require|Buffer|__dirname|__filename)\b/ },
  { name: 'globalThis', re: /\bglobalThis\b/ },
  { name: 'exponent operator (lowers to pow)', re: /\*\*/ },
  { name: 'Intl/crypto', re: /\b(Intl|crypto)\b/ },
];

/** Replaces comments and string/template/regex-free literal contents with spaces, keeping line structure. */
export function stripNonCode(source: string): string {
  let out = '';
  let i = 0;
  const n = source.length;
  while (i < n) {
    const c = source[i] as string;
    const d = source[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && source[i] !== '\n') (out += ' '), i++;
    } else if (c === '/' && d === '*') {
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) (out += source[i] === '\n' ? '\n' : ' '), i++;
      out += '  ';
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      out += c;
      i++;
      while (i < n && source[i] !== c) {
        if (source[i] === '\\') (out += ' '), i++;
        out += source[i] === '\n' ? '\n' : ' ';
        i++;
      }
      out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

export interface Violation { rule: string; line: number; text: string }

/** All purity violations in one file's text. Import specifiers are checked on the raw text (strings are blanked in the stripped copy). */
export function findViolations(source: string): Violation[] {
  const code = stripNonCode(source);
  const found: Violation[] = [];
  const lines = code.split('\n');
  lines.forEach((line, idx) => {
    for (const { name, re } of FORBIDDEN) if (re.test(line)) found.push({ rule: name, line: idx + 1, text: line.trim() });
    for (const m of line.matchAll(/\bMath\s*\.\s*([A-Za-z0-9_]+)/g)) {
      if (!ALLOWED_MATH.has(m[1] as string)) found.push({ rule: `Math.${m[1]}`, line: idx + 1, text: line.trim() });
    }
    // `Math` used without a member access (aliasing it would hide calls from this scan).
    if (/\bMath\b(?!\s*\.)/.test(line)) found.push({ rule: 'bare Math', line: idx + 1, text: line.trim() });
  });
  // Imports: relative, or @threat-command/packs/sim only.
  for (const m of source.matchAll(/^\s*(?:import|export)\b[^'"\n]*?from\s*['"]([^'"]+)['"]/gm)) {
    const spec = m[1] as string;
    if (!spec.startsWith('.') && spec !== '@threat-command/packs/sim') {
      found.push({ rule: `import of "${spec}"`, line: source.slice(0, m.index).split('\n').length, text: m[0].trim() });
    }
  }
  return found;
}

function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listTs(full));
    else if (name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('@threat-command/sim purity (static)', () => {
  const files = listTs(SRC);

  it('scans a non-trivial tree', () => {
    expect(files.length).toBeGreaterThan(60);
    expect(files.some((f) => f.replaceAll('\\', '/').endsWith('core/world.ts'))).toBe(true);
  });

  it('src has no forbidden global, Math member, exponent operator or external import', () => {
    const report: string[] = [];
    for (const file of files) {
      for (const v of findViolations(readFileSync(file, 'utf8'))) report.push(`${relative(SRC, file)}:${v.line} ${v.rule}: ${v.text}`);
    }
    expect(report).toEqual([]);
  });
});

describe('the purity scanner itself (it must be able to fail)', () => {
  it.each([
    ['Math.sin(x)', 'Math.sin'],
    ['const r = Math.random();', 'Math.random'],
    ['const t = Date.now();', 'Date'],
    ['const t = performance.now();', 'performance'],
    ['setTimeout(f, 1);', 'timer'],
    ['const y = x ** 2;', 'exponent operator (lowers to pow)'],
    ['document.title = "x";', 'DOM global'],
    ['const M = Math; M.sin(1);', 'bare Math'],
    ["import fs from 'node:fs';", 'import of "node:fs"'],
    ["import { x } from '@babylonjs/core';", 'import of "@babylonjs/core"'],
  ])('flags %s', (source, rule) => {
    expect(findViolations(source).map((v) => v.rule)).toContain(rule);
  });

  it.each([
    'const a = Math.sqrt(x) + Math.floor(y) + Math.PI;',
    "import type { A } from '@threat-command/packs/sim';",
    "import { b } from './b';",
    '// Math.random() in a comment\nconst s = "Date.now()";',
    '/* setTimeout */ const x = 1;',
  ])('accepts %s', (source) => {
    expect(findViolations(source)).toEqual([]);
  });
});
