// Save/load stage 2, decision SL-D9: the capture check. A checkpoint saves what is reachable from the world by reflection; state a closure keeps in a captured
// variable is not, so it must not exist. This test reads every source file of the sim (and the synthetic engines the scenarios use) and fails on any
// captured binding that can change, naming the file, the line and the name, unless the line carries a reviewed `// persist: <kind> - <why>` note.
// It also checks the class registry: every class the sim declares is registered for checkpoints (persistClasses), so a new class cannot be forgotten.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { registeredClassNames } from '../../src';
import { scanSource, staleAnnotations } from './captureScan';

const SIM = fileURLToPath(new URL('../../', import.meta.url));
const filesUnder = (dir: string, filter: (p: string) => boolean): string[] => {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const f of readdirSync(d).sort()) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (p.endsWith('.ts') && filter(p)) out.push(p);
    }
  };
  walk(dir);
  return out;
};
const sources = filesUnder(join(SIM, 'src'), () => true);
// the synthetic engines (`fixture:<name>`) the scenarios run on are world code too; the test files themselves are not
const fixtures = filesUnder(join(SIM, 'tests/fixtures'), (p) => !p.endsWith('.test.ts') && !p.endsWith('.d.ts'));

describe('the capture check (no hidden closure state)', () => {
  it('reads the whole sim', () => {
    expect(sources.length).toBeGreaterThan(300);
    expect(fixtures.length).toBeGreaterThan(30);
  });

  it('no source file keeps changing state in a captured variable', () => {
    const found: string[] = [];
    for (const f of [...sources, ...fixtures]) {
      for (const c of scanSource(relative(SIM, f), readFileSync(f, 'utf8'))) found.push(`${c.file}:${c.line} ${c.name} (${c.kind})`);
    }
    expect(found).toEqual([]);
  });

  it('every review note still sits on a reported capture (no stale notes)', () => {
    const stale: string[] = [];
    for (const f of [...sources, ...fixtures]) for (const line of staleAnnotations(relative(SIM, f), readFileSync(f, 'utf8'))) stale.push(`${relative(SIM, f)}:${line}`);
    expect(stale).toEqual([]);
  });

  it('every class the sim declares is registered for checkpoints', () => {
    const declared = new Set<string>();
    for (const f of [...sources, ...fixtures]) {
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/^(?:export )?(?:abstract )?class ([A-Za-z0-9_]+)([^{]*)\{/gm)) if (!/extends (\w*Error)\b/.test(m[2] ?? '')) declared.add(m[1] as string);
    }
    expect(declared.size).toBeGreaterThan(100);
    // the fixtures' classes register when their engines load; importing them all here makes the registry complete
    return Promise.all(fixtures.map((f) => import(f))).then(() => {
      const registered = new Set(registeredClassNames());
      expect([...declared].filter((c) => !registered.has(c)).sort()).toEqual([]);
    });
  });
});

describe('the scanner itself (each rule fails on the shape it is for)', () => {
  const scan = (src: string): string[] => scanSource('t.ts', src).map((c) => `${c.name}:${c.kind}`);

  it('a captured let a closure changes', () => {
    expect(scan('export function f() { let n = 0; return { tick() { n++; } }; }')).toEqual(['n:let']);
  });
  it('a captured container a closure fills, or hands to a function', () => {
    expect(scan('export function f() { const m = new Map(); return { add(k) { m.set(k, 1); } }; }')).toEqual(['m:const']);
    expect(scan('function ins(a, x) { a.push(x); }\nexport function f() { const order = []; return { add(x) { ins(order, x); } }; }')).toEqual(['order:const']);
  });
  it('a captured instance, and a parameter holding one', () => {
    expect(scan('class M { n = 0; step() { this.n++; } }\nexport function f() { const m = new M(); return { update() { m.step(); } }; }')).toEqual(['m:object']);
    expect(scan('export function wrap(machine) { return { update: () => machine.update() }; }')).toEqual(['machine:object']);
  });
  it('a creation-time value: a tick read when the closure was made, or computed from one', () => {
    expect(scan('export function f(ctx) { const t0 = ctx.tick; const end = t0 + 5; return { update(u) { return u.tick < end; } }; }')).toEqual(['end:variant']);
  });
  it('module state a function changes', () => {
    expect(scan('const seen = new WeakMap();\nexport function note(o) { seen.set(o, true); }')).toEqual(['seen:module']);
  });
  it('a record published through withState, a local helper, a synchronous callback and a reviewed note are not reported', () => {
    expect(scan('export function f() { const st = { n: 0 }; return withState({ tick() { st.n++; } }, st); }')).toEqual([]);
    expect(scan('export function f(xs) { let best = 0; const pick = (x) => { if (x > best) best = x; }; for (const x of xs) pick(x); return best; }')).toEqual([]);
    expect(scan('export function f(xs) { let n = 0; xs.forEach(() => { n++; }); return n; }')).toEqual([]);
    expect(scan('export function f() {\n  // persist: transient - a counter of one call\n  let n = 0;\n  return { tick() { n++; } };\n}')).toEqual([]);
  });
});
