// The `overlay.apply` command surface and the live-content contracts as M7 phase 0 freezes them (plan 7.2): the refusals the world owns,
// the provenance of an unchanged world, the log round trip, and the guarantee that none of it writes hash bytes. WP-A adds the live behaviour.
import { describe, expect, it } from 'vitest';
import type { OverlayV1 } from '@threat-command/packs/sim';
import type { Command, LiveConfig, SimEvent } from '../../src';
import { compileContent, flat, logToScenarioCommands, realParts } from '../../src';
import { miniRuleset } from '../fixtures/miniEngine';
import { makeContent, makeWorld } from '../fixtures/core';

const overlay: OverlayV1 = {
  schema: 'gen.overlay/1', id: 'o1', label: 'O1', targets: { pack: 'fixture:mini', schema: '^3' },
  patches: [{ op: 'set', kind: 'objects', entry: 'fx.Crusader', path: 'cost.money', value: 675 }],
};
const apply = (stack: readonly OverlayV1[] = [overlay], player = 1): Command => ({ type: 'overlay.apply', player, stack });
const rejections = (events: readonly SimEvent[]): Extract<SimEvent, { type: 'commandRejected' }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: 'commandRejected' }> => e.type === 'commandRejected');

const live = (): LiveConfig => ({ ruleset: miniRuleset(), prepare: (c) => c });

describe('overlay.apply (phase 0 contract)', () => {
  it('a world without live content says so: overlaysDisabled, objects [], no detail, nothing else', () => {
    const w = makeWorld();
    expect(w.live).toBeNull();
    w.enqueue(apply());
    const r = w.step();
    expect(rejections(r.events)).toEqual([{ type: 'commandRejected', tick: 1, player: 1, commandType: 'overlay.apply', objects: [], reason: 'overlaysDisabled' }]);
    expect(r.events.filter((e) => e.type === 'overlayApplied')).toEqual([]);
  });

  it('a controller never tunes: overlayNotAllowed, also when the world is live', () => {
    for (const config of [{}, { live: live() }]) {
      const w = makeWorld(config);
      w.enqueue(apply(), 'ai');
      expect(rejections(w.step().events).map((e) => e.reason)).toEqual(['overlayNotAllowed']);
    }
  });

  it('an unknown player is unknownPlayer', () => {
    const w = makeWorld();
    w.enqueue(apply([overlay], 9));
    expect(rejections(w.step().events).map((e) => `${e.player}:${e.reason}`)).toEqual(['9:unknownPlayer']);
  });

  it('a refused overlay.apply writes no hash bytes: the world hashes as if it had never been sent', () => {
    const a = makeWorld();
    const b = makeWorld();
    b.enqueue(apply());
    b.enqueue(apply(), 'ai');
    for (let i = 0; i < 3; i++) {
      a.step();
      b.step();
      expect(b.hash()).toBe(a.hash());
    }
  });

  it('World.live is the configuration it was created with; contentState starts at the start content', () => {
    const config = live();
    const w = makeWorld({ live: config });
    expect(w.live).toBe(config);
    expect(w.contentState()).toEqual({ startContentHash: w.content.contentHash, stackHash: null, liveDiffHash: null, applies: 0 });
    expect(makeWorld().contentState()).toEqual({ startContentHash: makeContent([]).contentHash, stackHash: null, liveDiffHash: null, applies: 0 });
  });

  it('is logged like every command, with its source, and round-trips through the scenario command form', () => {
    const w = makeWorld();
    w.enqueue(apply([overlay]));
    w.enqueue(apply([]));
    w.step();
    const log = w.commandLog();
    expect(log.map((l) => [l.tick, l.command.type, l.source])).toEqual([[1, 'overlay.apply', 'player'], [1, 'overlay.apply', 'player']]);
    const back = logToScenarioCommands(log, (i) => `p${i}`);
    expect(back).toEqual([
      { tick: 1, player: 'p1', type: 'overlay.apply', stack: [overlay] },
      { tick: 1, player: 'p1', type: 'overlay.apply', stack: [] },
    ]);
    expect(back.every((c) => c.objects === undefined)).toBe(true);
  });

  it('the real engine parts carry the content transform a live world re-runs on recompiled entries', () => {
    const parts = realParts(flat(80, 60), compileContent(miniRuleset()));
    expect(typeof parts.prepare).toBe('function');
    const content = compileContent(miniRuleset());
    const prepared = parts.prepare?.(content);
    expect(prepared?.templates.length).toBe(content.templates.length);
    expect(prepared?.contentHash).toBe(content.contentHash);
  });
});
