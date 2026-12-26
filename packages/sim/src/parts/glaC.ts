// Owner: WP-C (stub from the GLA milestone phase 0). Deception and infiltration, then the AI completion: disguise, booby traps, hijack, car bomb, the seven sabotage collides, the enter-type
// hunts (docs/plans/milestone-gla.md section 11, WP-C). The fragment is `partsGlaC`; its factories are the arrays the stub files of `infiltrate/` export, for gen.rules/5 content only
// (`isV5Content`, decision G-D3). The enter-and-collide seam itself is real code since phase 0 (`contain/enterCollide.ts`): C's modules fill `slots.infiltrate` through `attachInfiltrate`
// (`infiltrate/slot.ts`).

import { carBombFactories } from '../infiltrate/carBomb';
import { hijackFactories } from '../infiltrate/hijack';
import { sabotageFactories } from '../infiltrate/sabotage';
import type { SimContent } from '../contracts';
import { isV5Content } from './glaContent';
import type { PartsFragment } from './index';

export function partsGlaC(content: SimContent): PartsFragment {
  if (!isV5Content(content)) return {};
  return { factories: [...hijackFactories, ...carBombFactories, ...sabotageFactories] };
}
