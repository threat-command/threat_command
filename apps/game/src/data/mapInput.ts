// A loaded stock map in the form the sim takes (`MapPackInput`): the map document plus the grey bytes of height.png and
// cliffs.png. The sim reads no files, so the page decodes the images; the CLI does the same with the pack on disk.
import { decodePng } from '@threat-command/formats';
import type { MapPackInput } from '@threat-command/sim';
import type { MapV0, PackSource } from '@threat-command/packs';

/** First channel of a decoded image as a grey byte array, rows in the file's order (north first). */
export async function greyBytes(pack: PackSource, path: string, samples: { x: number; y: number }): Promise<Uint8Array> {
  const img = await decodePng(await pack.read(path));
  if (img.width !== samples.x || img.height !== samples.y) throw new Error(`${path} is ${img.width}x${img.height}, the map says ${samples.x}x${samples.y}`);
  const out = new Uint8Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = (img.data as Uint8Array)[i * img.channels] as number;
  return out;
}

export async function mapPackInputOf(loaded: { map: MapV0; mapPack: PackSource }): Promise<MapPackInput> {
  const { map, mapPack } = loaded;
  const samples = { x: map.grid.samplesX, y: map.grid.samplesY };
  // gen.map/3 bridges are sized by the pack's roads.json (a pack without one has no bridges to size)
  let roads: MapPackInput['roads'];
  if ((map as { bridges?: unknown[] }).bridges?.length) {
    try {
      roads = JSON.parse(new TextDecoder().decode(await mapPack.read('roads.json'))) as MapPackInput['roads'];
    } catch {
      roads = undefined;
    }
  }
  return { map, heights: await greyBytes(mapPack, map.heights, samples), cliffs: await greyBytes(mapPack, map.cliffs, samples), ...(roads === undefined ? {} : { roads }) };
}
