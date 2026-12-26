// The FI-6c-1 Fray renames (Snare Post, Workshop, Scrapyard) changed the ruleset's ids, but their models still ship under the old unit ids. A binding that names an id the
// release does not have draws the stand-in box in the game, so these pin that the bound art is in the release the game loads.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bindUnits, checkBindings } from '../bind-units';
import type { ArtIndex, ArtScaleConfig, BindObject } from '../bind-units';
import { REPO } from './helpers';

// `GEN_CONTENT_DIR` as the dev server reads it (a worktree has no packs/: the canonical checkout's release is named there), else the repo's own packs/2050-dist.
const RELEASE_INDEX = join(process.env['GEN_CONTENT_DIR'] ?? join(REPO, 'packs/2050-dist'), 'index.json');
const BINDINGS = join(REPO, 'content/packs/u2050-rules/unit-bindings.json');

describe('a renamed structure wears the art its release ships under', () => {
  const cfg: ArtScaleConfig = { schema: 'gen.art-scale/0', ratios: { infantry: 1, vehicle: 1, aircraft: 1, structure: 1 }, heightRatios: {}, packs: {}, overrides: {}, fallback: 1, renamedArt: { 'u2050.Scrapyard': 'u2050.Bazaar' } };
  const art: ArtIndex = {
    schema: 'gen.art-index/0', version: 'test',
    units: {
      'u2050.Bazaar': { pack: 'u2050-fray', group: 'unit:u2050.Bazaar', closeup: 'closeup:u2050.Bazaar' },
      'u2050.BazaarWreck': { pack: 'u2050-fray', group: 'unit:u2050.Bazaar', closeup: 'closeup:u2050.Bazaar' },
    },
  };
  const objs: BindObject[] = [{ id: 'u2050.Scrapyard', cls: 'structure', footprint: { majorRadius: 10, minorRadius: 10, height: 10 } }];

  it('binds the renamed id to the art and wreck the release has, and nothing is left unbound', () => {
    const b = bindUnits(objs, art, cfg);
    expect(b.unbound).toEqual([]);
    expect(b.bindings['u2050.Scrapyard']?.art).toBe('u2050.Bazaar');
    expect(b.bindings['u2050.Scrapyard']?.wreck).toBe('u2050.BazaarWreck');
    expect(checkBindings(b, new Set(['u2050.Scrapyard']), art, cfg.renamedArt)).toEqual([]);
  });

  it('without the rename the same object is unbound, which is what drew the stand-in box', () => {
    const b = bindUnits(objs, art, { ...cfg, renamedArt: undefined });
    expect(b.unbound).toEqual(['u2050.Scrapyard']);
  });
});

describe.skipIf(!existsSync(RELEASE_INDEX))('the committed bindings against the shipped 2050 release (packs/2050-dist)', () => {
  it('every bound unit and wreck has art in the release', () => {
    const units = (JSON.parse(readFileSync(RELEASE_INDEX, 'utf8')) as { units: Record<string, unknown> }).units;
    const bindings = (JSON.parse(readFileSync(BINDINGS, 'utf8')) as { bindings: Record<string, { art: string; wreck: string | null }> }).bindings;
    const missing: string[] = [];
    for (const [id, b] of Object.entries(bindings)) {
      if (units[b.art] === undefined) missing.push(`${id} -> ${b.art}`);
      if (b.wreck !== null && units[b.wreck] === undefined) missing.push(`${id} -> wreck ${b.wreck}`);
    }
    expect(missing).toEqual([]);
  });
});
