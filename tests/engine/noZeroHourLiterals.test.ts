// The engine assumes no game. docs/plans/two-paths.md section 6.2 (B1 to B15) removed every Zero Hour assumption from the sim, the client and the game page, and this test keeps them
// out: it fails on a `zh.` or `zh-` string, template or regular-expression literal in a source file of `packages/sim`, `packages/client` or `apps/game`, outside the short allow-list
// below (the Zero Hour-only QA paths, B15). Comments are ignored; the importer (`packages/importer`) is where Zero Hour's names live, and tests may use them.
//
// The scanner is a small TypeScript lexer (the TypeScript compiler API is not available under the native compiler): it blanks comments and collects the text of every literal.
// It is checked against synthetic sources below, and against the real tree by `scanned file count` and `lexer ended in code` assertions, so a scanner that sees nothing cannot pass.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative as nodeRelative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** The source roots the engine is made of. */
const SCANNED = ['packages/sim/src', 'packages/client/src', 'apps/game/src', 'packages/mapkit/src'];

/**
 * Files that may keep `zh.` literals, and how many lines each (B15: the Zero Hour-only QA scenes). A new literal in one of these files raises its count and fails the test too, so the
 * allowance cannot grow by accident. Every entry names why it is allowed.
 */
export const ALLOWED: ReadonlyArray<{ file: string; lines: number; why: string }> = [
  { file: 'apps/game/src/app.ts', lines: 12, why: 'B15: the look bench scene, the ?armies=1 scene and the fixture-to-Zero-Hour art alias (all ZH-only QA paths)' },
  { file: 'apps/game/src/frontDoor/dataSource.ts', lines: 1, why: 'the legacy localStorage key of the remembered data choice, read once and migrated to gen.data.source' },
  { file: 'packages/client/src/ui/skirmishChoice.ts', lines: 1, why: "EA's two skirmish-list-hidden maps (MapUtil.cpp, patch 1.03), named by id because gen.maps/0 has no hidden flag; moves to the importer when the index grows one" },
  { file: 'apps/game/src/sim/skirmish.ts', lines: 4, why: 'B15: the ?armies=1 QA armies, templates of a Zero Hour ruleset' },
];

// ---- the scanner ------------------------------------------------------------------------------------------------------------------------

export interface Lit { kind: 'string' | 'template' | 'regex'; text: string; line: number }
export interface Scan { literals: Lit[]; endedInCode: boolean }

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'yield', 'await', 'instanceof']);
const REGEX_AFTER_CHAR = '(,=:[!&|?{};+-*%<>~^';

/** Lexes TypeScript source into the literals it holds; comments are skipped. */
export function scanLiterals(src: string): Scan {
  const out: Lit[] = [];
  let i = 0;
  let line = 1;
  let lastSig = ''; // last significant character in code
  let lastWord = ''; // the identifier or keyword that ended just before
  let postfixBang = false; // the last `!` was a non-null assertion (`a[i]! / 2`), so a slash after it divides
  // template nesting: each `${` pushes the brace depth to return to
  const templates: number[] = [];
  let depth = 0;

  const advance = (): string => {
    const c = src[i++] as string;
    if (c === '\n') line++;
    return c;
  };
  const readTemplateChunk = (): void => {
    // inside a template: read to the closing backtick or to `${`
    const startLine = line;
    let text = '';
    for (;;) {
      if (i >= src.length) { out.push({ kind: 'template', text, line: startLine }); return; }
      const c = advance();
      if (c === '\\') { text += c + (i < src.length ? advance() : ''); continue; }
      if (c === '`') { out.push({ kind: 'template', text, line: startLine }); lastSig = '`'; lastWord = ''; return; }
      if (c === '$' && src[i] === '{') {
        advance();
        out.push({ kind: 'template', text, line: startLine });
        templates.push(depth);
        depth++;
        lastSig = '{'; lastWord = '';
        return;
      }
      text += c;
    }
  };

  while (i < src.length) {
    const c = src[i] as string;
    const n = src[i + 1];
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) advance(); i += 2; continue; }
    if (c === '"' || c === "'") {
      const startLine = line;
      advance();
      let text = '';
      while (i < src.length && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') { text += advance(); if (i < src.length) text += advance(); } else text += advance();
      }
      if (src[i] === c) advance();
      out.push({ kind: 'string', text, line: startLine });
      lastSig = c; lastWord = '';
      continue;
    }
    if (c === '`') { advance(); readTemplateChunk(); continue; }
    if (c === '{') { depth++; advance(); lastSig = '{'; lastWord = ''; continue; }
    if (c === '}') {
      advance();
      depth--;
      if (templates.length > 0 && templates[templates.length - 1] === depth) { templates.pop(); readTemplateChunk(); continue; }
      lastSig = '}'; lastWord = '';
      continue;
    }
    if (c === '/') {
      const regexAllowed = lastSig === '' || (REGEX_AFTER_CHAR.includes(lastSig) && !(lastSig === '!' && postfixBang)) || (lastWord !== '' && REGEX_AFTER_WORD.has(lastWord));
      if (regexAllowed) {
        const startLine = line;
        advance();
        let text = '';
        let inClass = false;
        while (i < src.length && src[i] !== '\n') {
          const d = src[i] as string;
          if (d === '\\') { text += advance(); if (i < src.length) text += advance(); continue; }
          if (d === '[') inClass = true;
          else if (d === ']') inClass = false;
          else if (d === '/' && !inClass) break;
          text += advance();
        }
        if (src[i] === '/') advance();
        while (i < src.length && /[a-z]/i.test(src[i] as string)) advance();
        out.push({ kind: 'regex', text, line: startLine });
        lastSig = ')'; lastWord = '';
        continue;
      }
      advance();
      lastSig = '/'; lastWord = '';
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let w = '';
      while (i < src.length && /[A-Za-z0-9_$]/.test(src[i] as string)) w += advance();
      lastWord = w; lastSig = 'a';
      continue;
    }
    if (/[0-9]/.test(c)) {
      while (i < src.length && /[0-9A-Za-z_.]/.test(src[i] as string)) advance();
      lastSig = '0'; lastWord = '';
      continue;
    }
    advance();
    if (!/\s/.test(c)) {
      postfixBang = c === '!' && (lastSig === ')' || lastSig === ']' || lastSig === 'a' || lastSig === '0');
      lastSig = c; lastWord = '';
    }
  }
  return { literals: out, endedInCode: templates.length === 0 && depth === 0 };
}

/** A `zh.` or `zh-` (or the regex spelling `zh\.`) that starts a word. */
const ZH = /(?<![A-Za-z0-9_$])zh(?:\\?\.|\\?-)/;

/** The lines (1-based) of the literals that hold a Zero Hour namespace or pack name. */
export function zeroHourLiteralLines(src: string): number[] {
  const lines = new Set<number>();
  // a template's quasi is split at each `${}`, so a literal that spans lines is reported at its first line
  for (const l of scanLiterals(src).literals) if (ZH.test(l.text)) lines.add(l.line);
  return [...lines].sort((a, b) => a - b);
}

// ---- the real tree ----------------------------------------------------------------------------------------------------------------------

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sourceFiles(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('the scanner', () => {
  it('finds a zh. or zh- literal in a string, a template and a regular expression, and nothing in a comment', () => {
    const src = [
      "const a = 'zh.Tank';", // 1
      'const b = `zh-skin/${x}`;', // 2
      "const c = id.replace(/^zh\\./, '');", // 3
      "// const d = 'zh.InAComment';", // 4
      '/* const e = "zh-InABlock"; */', // 5
      'const f = `${x}/zh.Tail`;', // 6
      'const g = "azh.notAWord";', // 7
      "const h = 'not-zh';", // 8
    ].join('\n');
    expect(zeroHourLiteralLines(src)).toEqual([1, 2, 3, 6]);
  });

  it('tells division from a regular expression and keeps its place through templates and nested braces', () => {
    const src = [
      'const half = total / 2 / 3;', // 1
      "const t = `${a ? `${b}` : 'x'} and ${ {k: 1}.k }`;", // 2
      "const re = /[/'\"]zh\\./;", // 3  (a slash and quotes inside a character class)
      "const after = 'zh.after';", // 4
      'const w = sizes[i % n]! / 64;', // 5  (a non-null assertion, then a division)
      "const nope = !/^zh\\./.test(s);", // 6  (a negation, then a regular expression)
    ].join('\n');
    const scan = scanLiterals(src);
    expect(scan.endedInCode).toBe(true);
    expect(zeroHourLiteralLines(src)).toEqual([3, 4, 6]);
  });

  it('is not fooled by a comment marker inside a string or a quote inside a comment', () => {
    const src = "const url = 'https://example/zh.x'; // it's a comment with a quote\nconst z = 'zh-ok';";
    expect(zeroHourLiteralLines(src)).toEqual([1, 2]);
  });
});

describe('no Zero Hour literal in the engine sources', () => {
  const files = SCANNED.flatMap((d) => sourceFiles(join(ROOT, d)));
  const found = new Map<string, number[]>();
  const unbalanced: string[] = [];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    if (!scanLiterals(text).endedInCode) unbalanced.push(relative(ROOT, f));
    const lines = zeroHourLiteralLines(text);
    if (lines.length > 0) found.set(relative(ROOT, f), lines);
  }

  it('scans the whole tree and the lexer ends every file in code (a scanner that sees nothing, or loses its place, cannot pass)', () => {
    expect(files.length).toBeGreaterThan(300);
    expect(unbalanced).toEqual([]);
  });

  it('every allow-listed file exists and holds exactly the number of literal lines it is allowed', () => {
    for (const a of ALLOWED) {
      expect(files.map((f) => relative(ROOT, f)), a.file).toContain(a.file);
      expect(found.get(a.file)?.length ?? 0, `${a.file} (${a.why})`).toBe(a.lines);
    }
  });

  it("holds no 'zh.' or 'zh-' literal outside the allow-list", () => {
    const allowed = new Set(ALLOWED.map((a) => a.file));
    const offenders = [...found].filter(([file]) => !allowed.has(file)).map(([file, lines]) => `${file}: line ${lines.join(', ')}`);
    expect(offenders.join('\n')).toBe('');
  });
});
