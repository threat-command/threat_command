// The map worker (docs/plans/maps-2050.md MK-4): generates and compiles a map off the page thread. The same `@threat-command/mapkit` code the CLI runs, so the same seed and settings give
// the same `logicHash` here and in Node (the Gate S1 determinism proof). Generation and compilation never run on the page thread.
import { compile, decodeFolder, encodeFolder, generateMap } from '@threat-command/mapkit';
import type { MapBiomeV0, MapGenSettingsV0, MapPaletteV0 } from '@threat-command/packs';
import type { MapRequest, MapResponse } from './protocol';
import { resultOf } from './result';

declare const self: { onmessage: ((e: { data: MapRequest }) => void) | null; postMessage(m: MapResponse): void };

self.onmessage = (e) => {
  const req = e.data;
  void (async () => {
    try {
      const t0 = performance.now();
      let folder;
      if (req.kind === 'generate') folder = generateMap({ settings: req.settings as MapGenSettingsV0, palette: req.palette as MapPaletteV0, biome: req.biome as MapBiomeV0, ...(req.mapId === undefined ? {} : { id: req.mapId }), ...(req.version === undefined ? {} : { version: req.version }) });
      else folder = await decodeFolder(req.files);
      const t1 = performance.now();
      const compiled = await compile(folder, { palette: req.palette as MapPaletteV0, ...(req.roadTypes === undefined ? {} : { roadTypes: req.roadTypes }) });
      const result = { ...resultOf(compiled, { generate: Math.round(t1 - t0), compile: Math.round(performance.now() - t1) }), source: encodeFolder(folder) };
      self.postMessage({ id: req.id, ok: true, result });
    } catch (err) {
      self.postMessage({ id: req.id, ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  })();
};
