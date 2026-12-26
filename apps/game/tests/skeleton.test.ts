import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
};
const viewer = JSON.parse(readFileSync(new URL('../../viewer/package.json', import.meta.url), 'utf8')) as typeof pkg;

describe('@threat-command/game skeleton', () => {
  it('serves on 127.0.0.1:7110 with strictPort', () => {
    expect(pkg.name).toBe('@threat-command/game');
    for (const key of ['dev', 'preview']) {
      const script = pkg.scripts[key] ?? '';
      expect(script).toContain('--port 7110');
      expect(script).toContain('--strictPort');
      expect(script).toContain('--host 127.0.0.1');
    }
  });

  it('uses the same Babylon versions as the viewer, pinned exactly', () => {
    for (const dep of ['@babylonjs/core', '@babylonjs/loaders']) {
      expect(pkg.dependencies[dep]).toBe(viewer.dependencies[dep]);
      expect(pkg.dependencies[dep]).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });
});
