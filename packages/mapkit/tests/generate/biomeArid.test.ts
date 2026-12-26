// The 2050 arid biome (docs/plans/map-props-art.md 7): a desert ground, the palette's own prop list (no temperate-only prop in it), sparse dead trees, and the temperate palette untouched.
import { describe, expect, it } from 'vitest';
import { generateMap } from '../../src';
import { loadBiome, loadPalette } from '../../cli/fixtureHost';
import { settingsOf } from '../helpers';

const palette = loadPalette('u2050');
const arid = loadBiome('u2050.arid');
const recipe = { biome: 'u2050.arid', roads: 'some' as const, water: 'mixed' as const, size: 'M' as const, players: 2 };
const TEMPERATE_ONLY = ['TreePine', 'TreeOak', 'TreeBirch', 'CivHouse', 'CivBlock'].map((n) => `u2050.prop.${n}`);

const propsOf = (folder: ReturnType<typeof generateMap>): string[] => folder.doc.objects.map((o) => o.template).filter((t) => t.startsWith('u2050.prop.'));

describe('u2050.arid', () => {
  it('is a biome the palette offers, after the default one', () => {
    expect(palette.biomes).toEqual(['u2050.temperate', 'u2050.arid', 'generic.temperate']);
    expect(Object.keys(palette.props)).toContain('u2050.arid');
    expect(arid.id).toBe('u2050.arid');
  });

  it('keeps every temperate-only prop out of its palette and out of a generated map', () => {
    const listed = (palette.props['u2050.arid'] ?? []).flatMap((c) => c.templates);
    for (const t of TEMPERATE_ONLY) expect(listed).not.toContain(t);
    const f = generateMap({ settings: settingsOf(7, recipe), palette, biome: arid });
    const made = new Set(propsOf(f));
    expect(made.size).toBeGreaterThan(3);
    for (const t of made) expect(listed).toContain(t);
    for (const t of TEMPERATE_ONLY) expect(made.has(t)).toBe(false);
  });

  it('paints the desert ground, with sparse dead trees against the temperate forest', () => {
    const f = generateMap({ settings: settingsOf(7, recipe), palette, biome: arid });
    expect(f.doc.textures.map((t) => t.type)).toEqual(['DesertSand', 'Clay', 'Dirt', 'DesertRock', 'Sand', 'Path'].map((n) => `u2050.terrain.${n}`));
    const dead = propsOf(f).filter((t) => t === 'u2050.prop.TreeDead').length;
    const wet = generateMap({ settings: settingsOf(7, { ...recipe, biome: 'u2050.temperate' }), palette, biome: loadBiome('u2050.temperate') });
    const green = propsOf(wet).filter((t) => /Tree/.test(t)).length;
    expect(dead).toBeGreaterThan(20);
    expect(dead).toBeLessThan(green / 3);
  });

  it('leaves the temperate palette as it was: every tree class has its full share', () => {
    for (const k of ['u2050.temperate', 'generic.temperate']) for (const c of palette.props[k] ?? []) expect(c.share).toBeUndefined();
  });
});
