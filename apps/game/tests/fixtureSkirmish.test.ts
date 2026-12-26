// `?fixture=skirmish` and `?autopilot=` (decision M6-D7) against WP-A's real controller: the host builds the fixture skirmish on the fixture map, puts a controller on the AI slot
// and, under autopilot, on the human slot too; `?debug=ai` gets the AI's own view. The sim worker registers the same kit (`simWorker.ts`).
import { describe, expect, it } from 'vitest';
import { skirmishMap } from '../../../packages/sim/tests/fixtures/skirmish';
import { skirmishParts, skirmishRuleset } from '../../../packages/sim/tests/fixtures/skirmishEngine';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

function host() {
  const posted: FromSim[] = [];
  const h = new SimHost({ fixtures: { skirmish: { ruleset: skirmishRuleset, parts: skirmishParts, map: skirmishMap } }, now: () => 0 }, (m) => void posted.push(m));
  return { h, posted };
}

const setup = (autopilot?: 'easy' | 'normal' | 'hard'): SimSetup => ({
  kind: 'fixture', fixture: 'skirmish', seed: 61,
  spawns: [{ template: 'fx.SupplyDock', owner: 0, x: 880, y: 1000, yawDeg: 0 }, { template: 'fx.Hq', owner: 1, x: 250, y: 150, yawDeg: 0 }, { template: 'fx.Hq', owner: 2, x: 950, y: 1050, yawDeg: 0 }],
  skirmish: {
    faction: 'fx.AiUsa', start: 1, opponent: { kind: 'none' }, startingCash: 10000,
    slots: [{ kind: 'human', difficulty: null, faction: 'fx.AiUsa', color: 2, start: 1 }, { kind: 'ai', difficulty: 'normal', faction: 'fx.AiChina', color: 1, start: 2 }],
    ...(autopilot === undefined ? {} : { autopilot }),
  },
});

describe('the fixture skirmish through the sim host', () => {
  it('puts the real controller on the AI slot only, and on the human slot too under autopilot', () => {
    const plain = host();
    plain.h.handle({ t: 'init', setup: setup() });
    const ready = plain.posted.find((m) => m.t === 'ready') as Extract<FromSim, { t: 'ready' }>;
    expect(ready.skirmish?.players.map((p) => [p.player, p.kind, p.controller])).toEqual([[1, 'human', false], [2, 'ai', true]]);
    const auto = host();
    auto.h.handle({ t: 'init', setup: setup('hard') });
    const readyAuto = auto.posted.find((m) => m.t === 'ready') as Extract<FromSim, { t: 'ready' }>;
    expect(readyAuto.skirmish?.players.map((p) => [p.player, p.controller])).toEqual([[1, true], [2, true]]);
    expect(auto.h.currentWorld?.map.waypoints.some((w) => w.name === 'player2Start')).toBe(true);
  });

  it('a player under autopilot is a computer player of that difficulty (EA lets a computer player\'s units hunt buildings; a human\'s ordinary hunt does not, so a "human" autopilot could never finish a game)', () => {
    const plain = host();
    plain.h.handle({ t: 'init', setup: setup() });
    expect(plain.h.currentWorld?.players.slice(1).map((p) => [p.type, p.difficulty])).toEqual([['human', null], ['computer', 'normal']]);
    const auto = host();
    auto.h.handle({ t: 'init', setup: setup('hard') });
    expect(auto.h.currentWorld?.players.slice(1).map((p) => [p.type, p.difficulty])).toEqual([['computer', 'hard'], ['computer', 'normal']]);
  });

  it('the AI builds and the autopilot human builds too: both bases grow and the AI debug view answers', () => {
    const { h, posted } = host();
    h.handle({ t: 'init', setup: setup('normal') });
    const world = h.currentWorld;
    expect(world).not.toBeNull();
    const began = { 1: 0, 2: 0 };
    for (let i = 0; i < 700; i++) {
      for (const e of (world as NonNullable<typeof world>).step().events) {
        if (e.type === 'constructionBegan') began[(world as NonNullable<typeof world>).get(e.id)?.owner as 1 | 2]++;
      }
    }
    expect(began[1]).toBeGreaterThanOrEqual(1);
    expect(began[2]).toBeGreaterThanOrEqual(1);
    h.handle({ t: 'aiDebug', player: 2 });
    const view = posted.filter((m): m is Extract<FromSim, { t: 'aiDebug' }> => m.t === 'aiDebug').pop();
    expect(view?.view?.difficulty).toBe('normal');
    expect(view?.view?.counters.length).toBeGreaterThan(0);
  });
});
