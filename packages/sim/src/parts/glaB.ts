// Owner: WP-B (stub from the GLA milestone phase 0). Containers, riders and transports: tunnels, the Combat Bike, the Battle Bus, the transport keys, the mob, the Toxin Truck's puddles, kill pilot
// and the infantry re-crew (docs/plans/milestone-gla.md section 11, WP-B). The fragment is `partsGlaB`; its factories are the arrays the stub files of the directories B owns export, for
// gen.rules/5 content only (`isV5Content`, decision G-D3). The per-player tunnel network itself is real code since phase 0 (`player/tunnels.ts`).

import { battleBusDeathFactories } from '../combat/battleBusDeath';
import { undeadBodyFactories } from '../combat/undeadBody';
import { riderChangeFactories } from '../contain/riderChange';
import { tunnelFactories } from '../contain/tunnel';
import { afterCooldownFactories } from '../fire/afterCooldown';
import { mobFactories } from '../mob';
import type { SimContent } from '../contracts';
import { isV5Content } from './glaContent';
import type { PartsFragment } from './index';

export function partsGlaB(content: SimContent): PartsFragment {
  if (!isV5Content(content)) return {};
  return {
    factories: [...tunnelFactories, ...riderChangeFactories, ...undeadBodyFactories, ...battleBusDeathFactories, ...mobFactories, ...afterCooldownFactories],
  };
}
