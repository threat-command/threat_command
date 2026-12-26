// The arid biome in the 2050 setup: a form can ask for it, anything else falls back to temperate, and the dry shrub stands in for the green bushes only on an arid map.
import { describe, expect, it } from 'vitest';
import { defaultForm } from '../../src/editor/ui/generate';
import { biome2050Of, settingsOfForm } from '../../src/ui/theme2050/maps';
import { formFrom } from '../../src/ui/theme2050/shell';
import { propLookOf } from '../../src/render/mapLayer';
import { settingsOf } from '../../src/editor/ui/generate';

describe('arid biome in the 2050 setup', () => {
  it('is selectable, and an unknown biome is temperate', () => {
    expect(biome2050Of('u2050.arid')).toBe('u2050.arid');
    expect(biome2050Of('u2050.temperate')).toBe('u2050.temperate');
    expect(biome2050Of('zh.desert')).toBe('u2050.temperate');
    expect(biome2050Of(undefined)).toBe('u2050.temperate');
    expect(settingsOfForm(defaultForm(5, 'u2050.arid'), settingsOf).biome).toBe('u2050.arid');
    expect(settingsOfForm(defaultForm(5, 'u2050.temperate'), settingsOf).biome).toBe('u2050.temperate');
  });

  it('keeps an arid form when remembered, and starts with less water', () => {
    expect(formFrom(defaultForm(5, 'u2050.arid'))?.biome).toBe('u2050.arid');
    expect(defaultForm(5, 'u2050.arid').waterAmount).toBe(12);
    expect(defaultForm(5, 'u2050.temperate').waterAmount).toBe(30);
  });

  it('draws the dry shrub for the green bushes on an arid map only', () => {
    expect(propLookOf('u2050.arid', 'u2050.prop.BushLow')).toBe('u2050.prop.BushDry');
    expect(propLookOf('u2050.arid', 'u2050.prop.BushTall')).toBe('u2050.prop.BushDry');
    expect(propLookOf('u2050.arid', 'u2050.prop.TreeDead')).toBe('u2050.prop.TreeDead');
    expect(propLookOf('u2050.temperate', 'u2050.prop.BushLow')).toBe('u2050.prop.BushLow');
    expect(propLookOf(undefined, 'u2050.prop.BushTall')).toBe('u2050.prop.BushTall');
  });
});
