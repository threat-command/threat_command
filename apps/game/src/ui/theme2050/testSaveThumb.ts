// A test save's thumbnail (docs/qa/test-saves.md): the build's test saves carry no picture, so the load screen draws each one's map the way the setup screen does (mapPreview.ts), with a
// badge in the colour of each player's start. Made when the row asks for it and kept for the session: making a map takes a moment.
import { shownColors } from './playerColors';
import type { SaveV1 } from '@threat-command/client/save/format';
import { settingsOf } from '../../editor/ui/generate';
import { markCanvas } from '../../flight/canvasRegistry';
import type { SkirmishSlotSetup } from '../../sim/protocol';
import { resolveMap } from './maps';
import type { MapServices } from './maps';
import { drawPreview, previewPixels, suppliesOf } from './mapPreview';
import type { Setup2050 } from './setupModel';

/** The size of a save's picture (the same as the save service's own thumbnails). */
export const THUMB_SIZE = { width: 320, height: 180 } as const;

const made = new Map<string, Promise<Uint8Array | null>>();

/** The picture of the map a test save is played on, as JPEG; null when the map cannot be made or the page cannot draw. */
export function testSaveThumbnail(id: string, read: () => Promise<SaveV1>, maps: MapServices, supplyIds: ReadonlySet<string>): Promise<Uint8Array | null> {
  let p = made.get(id);
  if (p === undefined) {
    p = (async () => {
      const st = (await read()).start as unknown as { setup: Setup2050; slots: SkirmishSlotSetup[] };
      const r = await resolveMap(maps, st.setup.map, settingsOf);
      const marks = r.map.startPositions.map((_, i) => {
        const s = st.slots.find((x) => x.start === i + 1);
        return { color: s === undefined ? null : (shownColors()[s.color]?.hex ?? null), label: '' };
      });
      const c = markCanvas(document.createElement('canvas'), 'save-thumbnail');
      c.width = THUMB_SIZE.width;
      c.height = THUMB_SIZE.height;
      drawPreview(c, previewPixels({ map: r.map, heights: r.heights, cliffs: r.cliffs }, 360), r.map.startPositions, suppliesOf(r.map, supplyIds), marks, THUMB_SIZE);
      const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', 0.85));
      return blob === null ? null : new Uint8Array(await blob.arrayBuffer());
    })().catch(() => null);
    made.set(id, p);
  }
  return p;
}
