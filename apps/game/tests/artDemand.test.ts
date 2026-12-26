// Which art a running match wants first, read off the objects it shows.
import { describe, expect, it } from 'vitest';
import { PRIORITY } from '@threat-command/client/content/download';
import { artDemand } from '../src/content/artDemand';
import type { DemandObject } from '../src/content/artDemand';

const at = (template: string, owner: number, x: number, extra: Partial<DemandObject> = {}): DemandObject => ({ template, owner, x, y: 0, ghost: false, disguise: null, ...extra });
// on screen: x < 100. Fogged ground: x >= 1000
const view = { viewer: 1, clear: (x: number) => x < 1000, onScreen: (x: number) => x < 100 };

describe('artDemand', () => {
  it('ranks own on screen, own away, others on screen, others away, then hidden', () => {
    const got = artDemand([
      at('mine', 1, 10), at('mineAway', 1, 2000), at('theirs', 2, 10), at('theirsAway', 2, 500),
      at('fogged', 2, 1500), at('shielded', 2, 10, { obscured: true }), at('remembered', 2, 1500, { ghost: true }),
    ], view);
    expect(Object.fromEntries(got)).toEqual({
      mine: PRIORITY.own, mineAway: PRIORITY.ownAway, theirs: PRIORITY.inView, theirsAway: PRIORITY.needed,
      fogged: PRIORITY.unseen, shielded: PRIORITY.unseen, remembered: PRIORITY.needed,
    });
  });

  it('a template takes its most urgent object, in any order; a disguise and a wreck are asked for too', () => {
    const got = artDemand([
      at('tank', 2, 10, { obscured: true }), at('tank', 1, 10), at('tank', 2, 500),
      at('spy', 1, 10, { disguise: { template: 'truck', player: 2 } }),
      at('hulk', 0, 10, { deadTemplate: 'jet' }),
    ], view);
    expect(got.get('tank')).toBe(PRIORITY.own);
    expect(got.get('truck')).toBe(PRIORITY.own);
    expect(got.get('wreck:jet')).toBe(PRIORITY.inView);
  });
});
