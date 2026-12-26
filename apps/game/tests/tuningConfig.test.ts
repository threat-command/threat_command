// The game's Vite config loads the way `npm run dev:game` and the launchd service load it (M7 WP-B): with GEN_OVERLAY_DIR set, the overlay store
// plugin is in the list. Guards a real failure: a bare `@threat-command/packs` import in the plugin was handed to Node's type stripping, which refuses
// TypeScript-only syntax elsewhere in that package, and the dev server did not start at all.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfigFromFile } from 'vite';

const dir = mkdtempSync(join(tmpdir(), 'gen-overlays-config-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('tuning config', () => {
  it('vite serve loads apps/game/vite.config.ts with the overlay store when GEN_OVERLAY_DIR is set, and without it in a build', async () => {
    const before = process.env.GEN_OVERLAY_DIR;
    process.env.GEN_OVERLAY_DIR = dir;
    try {
      const file = join(__dirname, '../vite.config.ts');
      const serve = await loadConfigFromFile({ command: 'serve', mode: 'development' }, file, undefined, 'silent');
      const names = (serve?.config.plugins ?? []).flat().map((p) => (p && typeof p === 'object' && 'name' in p ? p.name : null));
      expect(names).toContain('gen-overlay-store');
      const build = await loadConfigFromFile({ command: 'build', mode: 'production' }, file, undefined, 'silent');
      expect((build?.config.plugins ?? []).flat().map((p) => (p && typeof p === 'object' && 'name' in p ? p.name : null))).not.toContain('gen-overlay-store');
    } finally {
      if (before === undefined) delete process.env.GEN_OVERLAY_DIR; else process.env.GEN_OVERLAY_DIR = before;
    }
  });
});
