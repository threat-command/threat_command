// The determinism guard (docs/decisions.md "Deterministic maths across engines"). The engine's own `Math.sin` and friends are allowed to differ in the last bits between engines (Node 24 and Chrome 156
// differ on about 98,000 of 2.2 million results in tools/detmath/proof.ts), so no code that feeds sim state may call them: it uses `dmath` (packages/sim/src/math/dmath.ts), built from + - * / and `Math.sqrt` only.
// This reads the source TEXT of every directory on the state path, so it also catches code no scenario runs yet.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** Directories whose code computes values that end up in the sim's state or in the map the sim plays on (the generator, the compiler and the analyser included). */
export const STATE_PATH = ['packages/sim/src', 'packages/mapkit/src', 'packages/packs/src', 'apps/game/src/sim'];

const BANNED_MATH = ['sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'exp', 'log', 'log2', 'log10', 'log1p', 'expm1', 'cbrt', 'pow', 'hypot', 'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh', 'random'];

/** Blanks comments and string contents, keeping line numbers. */
export function stripNonCode(source: string): string {
  let out = ''; let i = 0; const n = source.length;
  while (i < n) {
    const c = source[i] as string; const d = source[i + 1];
    if (c === '/' && d === '/') { while (i < n && source[i] !== '\n') { out += ' '; i++; } }
    else if (c === '/' && d === '*') { while (i < n && !(source[i] === '*' && source[i + 1] === '/')) { out += source[i] === '\n' ? '\n' : ' '; i++; } out += '  '; i += 2; }
    else if (c === "'" || c === '"' || c === '`') {
      out += c; i++;
      while (i < n && source[i] !== c) { if (source[i] === '\\') { out += ' '; i++; } out += source[i] === '\n' ? '\n' : ' '; i++; }
      out += c; i++;
    } else { out += c; i++; }
  }
  return out;
}

export interface Violation { rule: string; line: number; text: string }

export function findViolations(source: string): Violation[] {
  const found: Violation[] = [];
  stripNonCode(source).split('\n').forEach((line, idx) => {
    for (const m of line.matchAll(/\bMath\s*\.\s*([A-Za-z0-9_]+)/g)) if (BANNED_MATH.includes(m[1] as string)) found.push({ rule: `Math.${m[1]}`, line: idx + 1, text: line.trim() });
    if (/\*\*/.test(line)) found.push({ rule: 'exponent operator (lowers to pow)', line: idx + 1, text: line.trim() });
    // aliasing `Math` (or destructuring it, or indexing it by a string) hides calls from the scan above
    if (/\bMath\b(?!\s*\.)/.test(line) || /\bMath\s*\[/.test(line)) found.push({ rule: 'bare Math', line: idx + 1, text: line.trim() });
  });
  return found;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== 'node_modules') out.push(...sourceFiles(p)); }
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('deterministic maths guard', () => {
  it('flags every banned call and alias', () => {
    for (const f of BANNED_MATH) expect(findViolations(`const a = Math.${f}(x);`).map((v) => v.rule)).toEqual([`Math.${f}`]);
    expect(findViolations('const a = x ** 2;').length).toBe(1);
    expect(findViolations('const { sin } = Math;').length).toBe(1);
    expect(findViolations("Math['sin'](1)").length).toBe(1);
    expect(findViolations('// Math.sin in a comment\nconst s = "Math.cos";\nMath.sqrt(2); Math.floor(1); Math.hypotenuse = 1;').map((v) => v.rule)).toEqual([]);
  });

  for (const dir of STATE_PATH) {
    it(`${dir} calls no engine-dependent maths`, () => {
      const files = sourceFiles(join(ROOT, dir));
      expect(files.length).toBeGreaterThan(5); // a scan of nothing proves nothing
      const bad: string[] = [];
      for (const f of files) for (const v of findViolations(readFileSync(f, 'utf8'))) bad.push(`${relative(ROOT, f)}:${v.line}: ${v.rule}: ${v.text}`);
      expect(bad).toEqual([]);
    });
  }
});
