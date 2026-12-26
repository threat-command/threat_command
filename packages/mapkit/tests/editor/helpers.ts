import { cloneFolder } from '../../src';
import type { MapSrcFolder } from '../../src';
import { MapDoc } from '../../src/editor';
import type { EditCommand } from '../../src/editor';
import { canonicalJson } from '../../src/json/canonical';
import { legacyFolderOf as folderOf } from '../helpers';

/** A fresh copy of First Light (the Gate S1 map: seed 1, 2 players, S). */
export const firstLight = (): MapSrcFolder => cloneFolder(folderOf(1));
export const openDoc = (): MapDoc => new MapDoc(firstLight());

/** A fingerprint of a folder: the canonical document and every raster. Equal strings mean byte-equal folders. */
export function folderBytes(f: MapSrcFolder): string {
  const h = (a: Uint8Array | Uint16Array): string => {
    let x = 2166136261;
    for (let i = 0; i < a.length; i++) x = Math.imul(x ^ (a[i] as number), 16777619) >>> 0;
    return `${a.length}:${x}`;
  };
  return [canonicalJson(f.doc), h(f.height), h(f.paint), h(f.passability)].join('|');
}

export const hill = (x = 1000, y = 1000, size = 120): EditCommand => ({ op: 'height.brush', args: { mode: 'raise', size, strength: 10, points: [[x, y], [x + 20, y], [x + 40, y + 10]] } });
