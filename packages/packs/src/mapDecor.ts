// Map-placed decor (Calder Ford clutter plan): small scenery pieces (walls, hedges, benches, crates, poles) of a map source's optional `decor` list. Render only: the sim never
// reads them, they never block, and `logicHash` never covers them. They draw through the client's PropLayer like the map's props, from the clutter kit
// (docs/plans/map-props-art.md 8). A shared `.tcmap` is untrusted: the caps below bound what the client builds from it.
import type { PtV0 } from './mapSrc';

/** Most decor entries one map may carry, and the clamp of an entry's uniform scale (the validator rejects outside it; the reader clamps again). */
export const MAX_MAP_DECOR = 20_000;
export const MIN_DECOR_SCALE = 0.5;
export const MAX_DECOR_SCALE = 2;
/** The clamp of a map object's own uniform `scale` (a prop placement in `objects`; `MapSrcObjectV0.scale`, `MapObjectV0.scale`). The validator rejects outside it; the sim and the prop layer clamp again. */
export const MIN_OBJECT_SCALE = 0.5;
export const MAX_OBJECT_SCALE = 3;

/** The templates decor may name: the clutter kit, the cliff rocks (CliffRock, CliffSlab, Scree: tools/content/props-decor.json) and the forest filler (pines, birches and bushes: the catalogue's own trees, drawn without being objects, so a forest does not cost the 2,000-object cap). Anything else is a fault (the reader skips it). */
export const MAP_DECOR_TEMPLATES: readonly string[] = [
  'Barrel', 'Crate', 'Bench', 'PicnicTable', 'Planter', 'TrashBin', 'Hydrant', 'UtilityPole', 'UtilityBox', 'PropaneTank',
  'TrashBags', 'Tyre', 'StoneWall', 'Hedge', 'PicketFence', 'Sandbags', 'RubbleHeap', 'ConcreteBarrier', 'Pallet', 'Mailbox',
  'RockSmall', 'StreetLight',
  'CliffRock', 'CliffSlab', 'Scree',
  'TreePine', 'TreeBirch', 'BushLow', 'BushTall', 'BushDry',
];

/** One piece: its template, ground position, heading in radians (counter-clockwise from east), an optional uniform scale (MIN_DECOR_SCALE to MAX_DECOR_SCALE; absent: the layer's own variation) and a uid unique among decor. */
export interface MapSrcDecorV0 { uid: string; template: string; pos: PtV0; angle: number; scale?: number }

/** The compiled list beside the map (`maps/<slug>/decor.json`, `gen.map-decor/0`): the source's decor as it is, in order. */
export interface MapDecorFileV0 { schema: 'gen.map-decor/0'; decor: MapSrcDecorV0[] }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPt = (v: unknown): v is PtV0 => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

/** The decor of a `decor.json` document: the well-formed entries of a known template, in order, scales clamped; null when the document is not a decor file. Reads a file the compiler wrote, but a `.tcmap` can carry a hand-edited one. */
export function parseMapDecor(doc: unknown): MapSrcDecorV0[] | null {
  if (!isObj(doc) || doc.schema !== 'gen.map-decor/0' || !Array.isArray(doc.decor)) return null;
  const out: MapSrcDecorV0[] = [];
  for (const d of doc.decor) {
    if (out.length >= MAX_MAP_DECOR) break; // past the cap the rest is ignored, not an error
    if (!isObj(d) || typeof d.uid !== 'string' || typeof d.template !== 'string' || !MAP_DECOR_TEMPLATES.includes(d.template) || !isPt(d.pos) || !isNum(d.angle)) continue;
    const e: MapSrcDecorV0 = { uid: d.uid, template: d.template, pos: [d.pos[0], d.pos[1]], angle: d.angle };
    if (isNum(d.scale)) e.scale = Math.min(MAX_DECOR_SCALE, Math.max(MIN_DECOR_SCALE, d.scale));
    out.push(e);
  }
  return out;
}
