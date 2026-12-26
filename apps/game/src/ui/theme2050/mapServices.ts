// The page's map services for the 2050 setup (WP-4F): the map worker (generate and compile, maps/client.ts), the committed core maps, and the player's own maps in the editor's
// library (the folder they chose, or the browser's private storage). Nothing here is sent anywhere.
import { MapLibrary } from '@threat-command/client/store/maps';
import { coreMeta, coreSlugs, coreSource, compileSourceInWorker, generateMapInWorker, paletteOf } from '../../maps/client';
import { openMapStore } from '../../editor/store';
import type { MapServices } from './maps';

export function pageMapServices(): MapServices {
  let library: Promise<MapLibrary | null> | null = null;
  const lib = (): Promise<MapLibrary | null> => (library ??= openMapStore().then((store) => new MapLibrary(store, { owner: 'skirmish-setup' })).catch(() => null));
  return {
    generate: generateMapInWorker,
    compile: (files, palette) => compileSourceInWorker(files, palette),
    paletteOf,
    coreSlugs,
    coreMeta,
    coreSource,
    mine: async () => { try { return (await (await lib())?.list()) ?? []; } catch { return []; } },
    mineSource: async (id) => (await lib())?.load(id) ?? null,
  };
}
