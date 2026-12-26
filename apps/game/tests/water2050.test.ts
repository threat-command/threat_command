// The 2050 game's water look is chosen per game (render/water2050.ts), as its light is (light2050.ts): the Zero Hour game keeps EA's water whatever the URL says.
import { NullEngine, Scene } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import { waterStyleFor } from '../src/render/water2050';
import { MapLayer } from '../src/render/mapLayer';

describe('the water look per game', () => {
  it('the 2050 game draws the 2050 water; ?water=zh there draws EA\'s (the look comparison)', () => {
    expect(waterStyleFor('2050', new URLSearchParams(''))).toBe('2050');
    expect(waterStyleFor('2050', new URLSearchParams('water=zh'))).toBe('zh');
    expect(waterStyleFor('2050', new URLSearchParams('water=anything'))).toBe('2050');
  });

  it('the Zero Hour game always draws EA\'s water', () => {
    expect(waterStyleFor('zh', new URLSearchParams(''))).toBe('zh');
    expect(waterStyleFor('zh', new URLSearchParams('water=2050'))).toBe('zh');
  });

  it('a map layer nobody told otherwise draws EA\'s water', () => {
    const layer = new MapLayer(new Scene(new NullEngine()));
    expect(layer.waterStyle()).toBe('zh');
  });
});
