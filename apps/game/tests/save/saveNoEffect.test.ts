// A save reads the world and changes nothing: a game saved every 300 ticks plays tick for tick like the same game never saved (both on the 2050 ruleset, four AI controllers).
import { describe, expect, it } from 'vitest';
import type { FromSim } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';
import { setup2050 } from './fixtures2050';

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

describe('saving has no effect on the game', () => {
  it('the world and controller hashes of a game saved every 300 ticks equal those of the game never saved, every tick for 2,400 ticks', async () => {
    const setup = await setup2050();
    const posted: FromSim[] = [];
    const saved = new SimHost({ now: () => 0 }, (m) => void posted.push(m));
    const plain = new SimHost({ now: () => 0 }, () => undefined);
    saved.handle({ t: 'init', setup });
    plain.handle({ t: 'init', setup });
    const ws = saved.currentWorld as NonNullable<SimHost['currentWorld']>;
    const wp = plain.currentWorld as NonNullable<SimHost['currentWorld']>;
    for (let i = 1; i <= 2400; i++) {
      if (i % 300 === 0) saved.handle({ t: 'save', id: i });
      saved.stepOnce();
      plain.stepOnce();
      expect(hex(ws.hash()), `tick ${i}`).toBe(hex(wp.hash()));
    }
    expect(hex(ws.controllersHash())).toBe(hex(wp.controllersHash()));
    expect(posted.filter((m) => m.t === 'save')).toHaveLength(8);
  }, 120_000);
});
