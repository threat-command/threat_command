// Every canvas-drawn texture must register its pixels with `keepPixels`, or the recovery cannot bring it back after a lost GL context (render/dynamicPixels.ts: the browser blanks the canvas,
// the supply crates came back black). This is the registry check: a source scan, so it guards the rule "no painted texture without a kept copy" and not what keepPixels does (that is
// packages/client/tests/dynamicPixels.test.ts and the browser check in docs/client/context-loss.md). The editor is scanned too: it draws on the same engine.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative as nodeRelative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function sources(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (p.endsWith('.ts') && !p.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

describe('painted textures register their pixels', () => {
  const files = [...sources(join(ROOT, 'apps/game/src')), ...sources(join(ROOT, 'packages/client/src'))];
  const painted = files
    .map((f) => ({ f: relative(ROOT, f), text: readFileSync(f, 'utf8') }))
    .map((x) => ({ ...x, made: (x.text.match(/new DynamicTexture\(/g) ?? []).length, kept: (x.text.match(/\bkeepPixels\(/g) ?? []).length }))
    .filter((x) => x.made > 0);

  it('finds the known painters (the scan is looking at the right tree)', () => {
    const names = painted.map((x) => x.f);
    for (const must of ['apps/game/src/render/gatherRig.ts', 'apps/game/src/render/puffs.ts', 'apps/game/src/render/markers.ts', 'apps/game/src/render/units.ts', 'packages/client/src/editor/markers.ts']) expect(names).toContain(must);
  });

  it('every file that creates a DynamicTexture calls keepPixels at least once for each', () => {
    const bad = painted.filter((x) => x.kept < x.made).map((x) => `${x.f}: ${x.made} DynamicTexture, ${x.kept} keepPixels`);
    expect(bad).toEqual([]);
  });
});
