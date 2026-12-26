// Owner: WP-B. What the road layer needs from the look pass without being handed it (the map layer that builds it is WP-C's and does not pass it): the world uniforms to register the road
// material with (so the roads get the cloud, light-map and shadow terms of the terrain) and whether the junction pass is on (`?look=-junctions`). WP-B's subsystem factories set it.
import type { WorldLookUniforms } from '../look/worldLook';

export const roadWorld: { world: WorldLookUniforms | null; junctions: boolean } = { world: null, junctions: true };
