// `control` `freeze` (Look milestone QA, ?freeze=<tick>): the sim runs to a tick as fast as it can, quietly until the warm stretch, then pauses there.
import { describe, expect, it } from 'vitest';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { FREEZE_WARM_TICKS, SimHost } from '../src/sim/simHost';

const SPAWNS = [
  { template: 'fx.Crusader', owner: 1, x: 200, y: 300, yawDeg: 0 },
  { template: 'fx.Overlord', owner: 2, x: 600, y: 300, yawDeg: 180 },
];

function host() {
  const sent: FromSim[] = [];
  const h = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, now: () => 0 }, (m) => { sent.push(structuredClone(m, undefined)); });
  const send = (m: ToSim): void => h.handle(m);
  send({ t: 'init', setup: { kind: 'fixture', seed: 1, spawns: SPAWNS } });
  sent.length = 0;
  return { h, sent, send };
}
const ticks = (sent: FromSim[]): number[] => sent.flatMap((m) => (m.t === 'tick' ? [m.tick] : []));

describe('freeze', () => {
  it('runs to the tick in one pump, pauses, and sends a snapshot for the warm stretch only (plus one silent one that opens it)', () => {
    const { h, sent, send } = host();
    send({ t: 'control', action: 'freeze', tick: 60, warm: 5 });
    h.pump(0);
    expect(h.tick).toBe(60);
    expect(h.isPaused).toBe(true);
    // the silent snapshot at tick 55, then one per step of the warm stretch: 56..60
    expect(ticks(sent)).toEqual([55, 56, 57, 58, 59, 60]);
    const silent = sent.find((m) => m.t === 'tick' && m.tick === 55);
    expect(silent && silent.t === 'tick' ? silent.events : null).toEqual([]);
  });

  it('is deterministic: the same game frozen at the same tick has the same world hash as one stepped there', () => {
    const a = host();
    a.send({ t: 'control', action: 'freeze', tick: 90, warm: 10 });
    a.h.pump(0);
    const b = host();
    for (let i = 0; i < 90; i++) b.h.stepOnce();
    expect(a.h.currentWorld!.hash()).toBe(b.h.currentWorld!.hash());
  });

  it('a warm stretch longer than the run is all normal steps; a zero warm stretch still reports the state at the tick', () => {
    const all = host();
    all.send({ t: 'control', action: 'freeze', tick: 20, warm: 500 });
    all.h.pump(0);
    expect(ticks(all.sent)).toEqual(Array.from({ length: 21 }, (_, i) => i)); // the silent opening snapshot at tick 0, then every step
    const none = host();
    none.send({ t: 'control', action: 'freeze', tick: 20, warm: 0 });
    none.h.pump(0);
    expect(none.h.tick).toBe(20);
    expect(ticks(none.sent).at(-1)).toBe(20);
    expect(ticks(none.sent).length).toBeLessThanOrEqual(2);
  });

  it('after the freeze the sim stays paused until resumed, and a tick already passed freezes at once', () => {
    const { h, send } = host();
    send({ t: 'control', action: 'freeze', tick: 30 });
    h.pump(0);
    h.pump(10_000);
    expect(h.tick).toBe(30);
    send({ t: 'control', action: 'freeze', tick: 10 });
    h.pump(0);
    expect(h.tick).toBe(30);
    expect(h.isPaused).toBe(true);
    send({ t: 'control', action: 'resume' });
    h.pump(0);
    h.pump(100);
    expect(h.tick).toBeGreaterThan(30);
  });

  it('the default warm stretch is five seconds of ticks', () => {
    expect(FREEZE_WARM_TICKS).toBe(150);
  });
});
