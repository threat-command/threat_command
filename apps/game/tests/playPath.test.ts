// The play path never loads the importer (docs/plans/two-paths.md 5.1 step 6, gate TP2 item 1): a static import-graph walk from the modules the game starts from. Type-only imports are erased
// and do not count; dynamic imports are separate chunks loaded on demand (the intake loads the importer only when a copy is added) and are not followed.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative as nodeRelative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

const repo = fileURLToPath(new URL('../../..', import.meta.url));

/** `@threat-command/<pkg>/<sub>` -> a file, through the package's `exports` map (a `*` pattern too). A bare `@threat-command/<pkg>` is its `.` export. */
function resolveAlias(spec: string): string | null {
  const m = /^@threat-command\/(\w+)(?:\/(.+))?$/.exec(spec);
  if (m === null) return null;
  const [, pkg, sub] = m;
  const dir = join(repo, 'packages', pkg as string);
  const exportsMap = (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { exports?: Record<string, string> }).exports ?? {};
  const key = sub === undefined ? '.' : `./${sub}`;
  if (exportsMap[key] !== undefined) return join(dir, exportsMap[key] as string);
  for (const [pattern, target] of Object.entries(exportsMap)) {
    if (!pattern.endsWith('/*')) continue;
    const prefix = pattern.slice(0, -1);
    if (key.startsWith(prefix)) return join(dir, target.replace('*', key.slice(prefix.length)));
  }
  return null;
}

function resolveRelative(from: string, spec: string): string | null {
  const p = resolve(dirname(from), spec);
  for (const c of [`${p}.ts`, join(p, 'index.ts'), p]) if (existsSync(c) && /\.ts$/.test(c)) return c;
  return null;
}

/** Static, value imports of one file: `import x from`, `import {a} from`, `export {..} from`, `export * from`, side-effect imports. */
export function staticImports(src: string): string[] {
  const out: string[] = [];
  const re = /(?:^|\n)\s*(import|export)\s+(type\s+)?(?:[\w*${},\s]+?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (let m = re.exec(src); m !== null; m = re.exec(src)) {
    if (m[2] !== undefined) continue; // `import type` / `export type`
    // `import { type A, type B } from` still loads the module only if some name is a value; keep the conservative reading unless every name is `type`
    const clause = /(?:import|export)\s+(\{[^}]*\})\s+from/.exec(m[0]);
    if (clause !== null) {
      const names = (clause[1] as string).replace(/[{}]/g, '').split(',').map((n) => n.trim()).filter(Boolean);
      if (names.length > 0 && names.every((n) => n.startsWith('type '))) continue;
    }
    out.push(m[3] as string);
  }
  return out;
}

/** Every repo file reachable by static imports from `entries`, with the first path that reached it. */
export function reach(entries: readonly string[]): Map<string, string> {
  const seen = new Map<string, string>();
  const queue = entries.map((e) => join(repo, e));
  for (const e of queue) seen.set(e, relative(repo, e));
  while (queue.length > 0) {
    const file = queue.shift() as string;
    for (const spec of staticImports(readFileSync(file, 'utf8'))) {
      const target = spec.startsWith('.') ? resolveRelative(file, spec) : resolveAlias(spec);
      if (target === null || seen.has(target) || !existsSync(target)) continue;
      seen.set(target, `${seen.get(file)} -> ${relative(repo, target)}`);
      queue.push(target);
    }
  }
  return seen;
}

const IMPORTER = join(repo, 'packages/importer');
/** The one importer file the play path may reach: a leaf with the pack directory names (no imports of its own). */
const LEAF = join(repo, 'packages/importer/src/packLayout.ts');

describe('the play path never loads the importer', () => {
  const entries = [
    'apps/game/src/data/storeGameData.ts',
    'packages/client/src/store/storeData.ts',
    'apps/game/src/data/gameData.ts',
    'apps/game/src/app.ts',
    'apps/game/src/sim/simWorker.ts',
  ];

  it('walks a real graph', () => {
    const graph = reach(entries);
    expect(graph.size).toBeGreaterThan(100);
    expect([...graph.keys()].map((f) => relative(repo, f))).toContain('packages/client/src/store/contentStore.ts');
  });

  it('no static import from the game, its store or its sim worker reaches packages/importer', () => {
    const hits = [...reach(entries)].filter(([f]) => f.startsWith(IMPORTER) && f !== LEAF).map(([, via]) => via);
    expect(hits).toEqual([]);
    expect(readFileSync(LEAF, 'utf8')).not.toMatch(/^\s*import /m);
  });

  it('the install worker and the intake DO reach it (the walk can see the importer when it is there)', () => {
    const hits = [...reach(['packages/client/src/worker/installWorker.ts'])].filter(([f]) => f.startsWith(IMPORTER));
    expect(hits.length).toBeGreaterThan(10);
  });

  it('the import-statement reader skips type imports and keeps value imports', () => {
    expect(staticImports("import type { A } from '@threat-command/importer';\nimport { type B } from '@threat-command/importer';\nimport { c } from '@threat-command/importer';\nexport * from './x';")).toEqual(['@threat-command/importer', './x']);
  });
});

// The mod app (docs/plans/mod-app.md WP-C, decision MOD-D1): a second page of the game that loads neither the importer nor Babylon. Its install and dev-data
// branches are dynamic imports (separate chunks), so the static graph from its entry must reach neither.
describe('the mod app page never loads the importer or Babylon', () => {
  const MOD_ENTRY = 'apps/game/src/mod/main.ts';
  const graph = reach([MOD_ENTRY]);
  const files = [...graph.keys()].map((f) => relative(repo, f));

  it('walks a real graph from the mod entry: the page, its model and its stores', () => {
    expect(graph.size).toBeGreaterThan(40);
    for (const f of ['apps/game/src/mod/ui/grid.ts', 'apps/game/src/mod/session.ts', 'packages/client/src/mods/edits.ts', 'packages/client/src/mods/views.ts', 'packages/client/src/mods/store.ts', 'packages/client/src/tuning/model.ts']) {
      expect(files).toContain(f);
    }
  });

  it('reaches no packages/importer file but the pack-layout leaf', () => {
    const hits = [...graph].filter(([f]) => f.startsWith(IMPORTER) && f !== LEAF).map(([, via]) => via);
    expect(hits).toEqual([]);
  });

  it('no file it reaches imports @babylonjs/* (the 3D engine)', () => {
    const hits = [...graph].filter(([f]) => staticImports(readFileSync(f, 'utf8')).some((s) => s.startsWith('@babylonjs/'))).map(([, via]) => via);
    expect(hits).toEqual([]);
  });

  it('the install and dev-data readers, the game\'s data source and the App stay out of the static graph (dynamic imports only)', () => {
    for (const f of ['apps/game/src/mod/devRules.ts', 'apps/game/src/mod/storedRules.ts', 'apps/game/src/data/gameData.ts', 'apps/game/src/data/storeGameData.ts', 'apps/game/src/app.ts', 'apps/game/src/games/native2050.ts']) {
      expect(files).not.toContain(f);
    }
  });

  it('the Babylon check can see Babylon when it is there (the game reaches it)', () => {
    const game = [...reach(['apps/game/src/app.ts'])].filter(([f]) => staticImports(readFileSync(f, 'utf8')).some((s) => s.startsWith('@babylonjs/')));
    expect(game.length).toBeGreaterThan(5);
  });
});
