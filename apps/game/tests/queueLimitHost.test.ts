// The skirmish setup's "Build queue size" through the sim host: SkirmishSetup.queueLimit becomes the world's limit; without it the world has none and hashes as before.
import { describe, expect, it } from 'vitest';
import { skirmishMap } from '../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

function started(queueLimit?: number) {
  const posted: FromSim[] = [];
  const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void posted.push(m));
  const setup: SimSetup = {
    kind: 'fixture', fixture: 'skirmish', seed: 61,
    spawns: [{ template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 }],
    skirmish: {
      faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: 10000,
      slots: [{ kind: 'human', difficulty: null, faction: 'fx.AiUsa', color: 2, start: 1 }, { kind: 'ai', difficulty: 'normal', faction: 'fx.AiChina', color: 1, start: 2 }],
      ...(queueLimit === undefined ? {} : { queueLimit }),
    },
  };
  h.handle({ t: 'init', setup });
  return { h, posted };
}

describe('the build queue size through the sim host', () => {
  it('a setup that names no limit starts a world with none', () => {
    expect(started().h.currentWorld?.queueLimit).toBeNull();
  });

  it('a setup that names one starts the world with it', () => {
    expect(started(15).h.currentWorld?.queueLimit).toBe(15);
  });

  it('only the game that sets it hashes differently', () => {
    const hashAfter = (limit?: number): number => {
      const { h } = started(limit);
      const w = h.currentWorld as NonNullable<typeof h.currentWorld>;
      for (let i = 0; i < 3; i++) w.step();
      return w.hash();
    };
    expect(hashAfter()).toBe(hashAfter());
    expect(hashAfter(15)).not.toBe(hashAfter());
  });
});
