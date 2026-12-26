// The @threat-command/client extraction (decision M5-D8, WP-D acceptance 1): the game reaches the viewer's code only through the shared package.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
};

describe('extraction', () => {
  it('no file of apps/game imports @threat-command/viewer or reaches into apps/viewer', () => {
    const files = [...walk(join(root, 'apps/game/src')), ...walk(join(root, 'apps/game/tests'))].filter((f) => !f.endsWith('extraction.test.ts'));
    expect(files.length).toBeGreaterThan(20);
    const offenders = files.filter((f) => /@threat-command\/viewer|\/viewer\/src\//.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
    expect(JSON.parse(readFileSync(join(root, 'apps/game/package.json'), 'utf8')).dependencies['@threat-command/viewer']).toBeUndefined();
  });

  it('the viewer imports the moved modules from @threat-command/client, and the package holds them', () => {
    const viewer = walk(join(root, 'apps/viewer/src')).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(viewer).toContain("from '@threat-command/client/data/mapSource'");
    expect(viewer).toContain("from '@threat-command/client/worker/client'");
    for (const moved of ['data/unitSource.ts', 'worker/importWorker.ts', 'render/stateLogic.ts', 'map/objectLayer.ts', 'dev/devDataPlugin.ts', 'map/terrainFactory.ts']) {
      expect(statSync(join(root, 'packages/client/src', moved)).isFile(), moved).toBe(true);
    }
  });

  it('the viewer keeps only what is its own: the scene, the unit and map views, Compare mode, the stub pages and the UI', () => {
    const own = walk(join(root, 'apps/viewer/src')).map((f) => f.slice(join(root, 'apps/viewer/src').length + 1).replaceAll('\\', '/')).sort();
    expect(own).toEqual([
      // the Audio Library page (rate, favourite and recategorise the sound library; ae409186)
      'audio/app.ts', 'audio/icons.ts', 'audio/main.ts', 'audio/model.ts', 'audio/picker.ts', 'audio/player.ts', 'audio/review.ts', 'audio/store.ts',
      'compare/compareController.ts', 'compare/compareMath.ts', 'compare/compareView.ts',
      'dev/stubPack.ts', 'dev/syntheticMap.ts', 'dev/testHooks.ts', 'main.ts', 'map/cameraPresets.ts', 'map/mapView.ts', 'map/stubMapPage.ts',
      'render/scene.ts', 'render/unitView.ts', 'ui/app.ts', 'ui/dom.ts', 'ui/inspector.ts', 'ui/mapList.ts', 'ui/unitList.ts',
    ]);
  });
});
