// Owner: WP-D (setup, client). The skirmish and map-object setup in `setup/*` is called by the scenario runner and the game
// host directly, not through the world, so this fragment is empty until WP-D needs a component or a handler of its own.

import type { SimContent } from '../contracts';
import type { PartsFragment } from './index';

export function partsD(_content: SimContent): PartsFragment {
  return {};
}
