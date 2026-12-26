// Browser entry for one map (plan section 4.2): the viewer's worker calls `convertMap` and gets the map's pack files plus
// the terrain, water and macro textures it needs. The implementation is shared with the batch (maps/convertMap.ts).
export { convertMap } from '../maps/convertMap';
export type { ConvertedMap, ConvertMapOptions } from '../maps/contracts';
