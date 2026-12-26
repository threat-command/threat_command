// A map conversion returns files qualified by pack directory; the page sorts them into the maps pack and the skin pack by the names of the game's own layout, not by names it knows
// (docs/plans/two-paths.md B1).
import { describe, expect, it } from 'vitest';
import { ZERO_HOUR_PACK_LAYOUT } from '@threat-command/importer';
import { routeMapFiles } from '../src/data/mapSource';

const bytes = (n: number): Uint8Array => new Uint8Array([n]);

describe('routeMapFiles', () => {
  const files: [string, Uint8Array][] = [
    ['zh-maps/maps/dunes/map.json', bytes(1)], ['zh-maps/maps/dunes/height.png', bytes(2)], ['zh-skin/terrain/sand.png', bytes(3)], ['elsewhere/ignored.txt', bytes(4)],
  ];

  it('sorts files into the maps pack and the skin pack by the layout\'s names, and finds the map\'s own directory', () => {
    const r = routeMapFiles(files, { rules: 'zh-rules', maps: 'zh-maps', skin: 'zh-skin' });
    expect(r.maps.map(([p]) => p)).toEqual(['maps/dunes/map.json', 'maps/dunes/height.png']);
    expect(r.skin.map(([p]) => p)).toEqual(['terrain/sand.png']);
    expect(r.mapDir).toBe('maps/dunes/');
  });

  it('knows no names of its own: another layout sorts another game\'s files, and the first game\'s are not its files', () => {
    const other = files.map(([p, b]): [string, Uint8Array] => [p.replace('zh-maps', 'pk-maps').replace('zh-skin', 'pk-skin'), b]);
    const r = routeMapFiles(other, { rules: 'pk-rules', maps: 'pk-maps', skin: 'pk-skin' });
    expect(r.mapDir).toBe('maps/dunes/');
    expect(r.maps).toHaveLength(2);
    expect(routeMapFiles(files, { rules: 'pk-rules', maps: 'pk-maps', skin: 'pk-skin' })).toEqual({ maps: [], skin: [], mapDir: null });
  });

  it('is null when the conversion carries no map.json', () => {
    expect(routeMapFiles([['zh-maps/maps/dunes/look.json', bytes(1)]], ZERO_HOUR_PACK_LAYOUT).mapDir).toBeNull();
  });

  it('the importer\'s own layout is what the worker\'s files are qualified by', () => {
    expect(routeMapFiles(files, ZERO_HOUR_PACK_LAYOUT).mapDir).toBe('maps/dunes/');
  });
});
