// Build queue size: the per-producer `MaxQueueEntries` and the game-wide `SimConfig.queueLimit` that replaces it (docs/components/production.md).
// Each test names the mechanism it guards; the mutations are in the commit that added it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { OverlayV1, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, logToScenarioCommands, overlayRuleset, parseScenario, runScenario, startSettingsOf } from '../../src';
import { classifyLiveField } from '../../src/content/liveFields';
import type { CommandRejectReason, SimObject } from '../../src';
import { aWorld } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';
import { baseAParts, baseARuleset } from '../fixtures/baseAEngine';

const at = (a: AWorld, template: string, x = 300, y = 300): SimObject => a.world.create(template, 1, { x, y, z: 0 }, 0);
const trainN = (a: AWorld, producer: SimObject, template: string, n: number): void => {
  for (let i = 0; i < n; i++) a.world.enqueue({ type: 'train', player: 1, objects: [producer.id], template });
};
const reasons = (a: AWorld): CommandRejectReason[] => a.ofType('commandRejected').map((e) => e.reason);

describe('per-producer MaxQueueEntries', () => {
  it('a producer refuses the entry after its own MaxQueueEntries (fx.TestFactory holds 3, fx.BurstFactory 9)', () => {
    const a = aWorld({ money: 100000 });
    const small = at(a, 'fx.TestFactory');
    const big = at(a, 'fx.BurstFactory', 600, 300);
    trainN(a, small, 'fx.Plain', 4);
    trainN(a, big, 'fx.Triple', 10);
    a.step(1);
    expect(small.slots.production?.entries()).toHaveLength(3);
    expect(big.slots.production?.entries()).toHaveLength(9);
    expect(reasons(a)).toEqual(['queueFull', 'queueFull']);
  });

  it('a world with no game-wide limit reports null', () => {
    expect(aWorld().world.queueLimit).toBeNull();
  });
});

describe('game-wide queueLimit', () => {
  it('raises every producer: the factory that holds 3 takes 5, and refuses the 6th queueFull', () => {
    const a = aWorld({ money: 100000, queueLimit: 5 });
    const f = at(a, 'fx.TestFactory');
    trainN(a, f, 'fx.Plain', 6);
    a.step(1);
    expect(f.slots.production?.entries()).toHaveLength(5);
    expect(reasons(a)).toEqual(['queueFull']);
  });

  it('lowers every producer too: the factory that holds 9 takes 2', () => {
    const a = aWorld({ money: 100000, queueLimit: 2 });
    const f = at(a, 'fx.BurstFactory');
    trainN(a, f, 'fx.Triple', 3);
    a.step(1);
    expect(f.slots.production?.entries()).toHaveLength(2);
    expect(reasons(a)).toEqual(['queueFull']);
  });

  it('applies to upgrades as well as units (the research path checks the same limit)', () => {
    const a = aWorld({ money: 100000, queueLimit: 1 });
    const f = at(a, 'fx.TestFactory');
    trainN(a, f, 'fx.Plain', 1);
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [f.id], upgrade: 'fx.UpgSci' });
    a.step(1);
    expect(f.slots.production?.entries()).toHaveLength(1);
    expect(reasons(a)).toEqual(['queueFull']);
    // without the game-wide limit the factory (3) has room, so the upgrade gets past the queue check (a later check may still refuse it)
    const b = aWorld({ money: 100000 });
    const g = at(b, 'fx.TestFactory');
    trainN(b, g, 'fx.Plain', 1);
    b.world.enqueue({ type: 'upgrade', player: 1, objects: [g.id], upgrade: 'fx.UpgSci' });
    b.step(1);
    expect(reasons(b)).not.toContain('queueFull');
  });

  it('QueueView.maxEntries is the effective limit', async () => {
    const { queues } = await import('../../src/ui/query');
    const plain = aWorld({ money: 100000 });
    const f1 = at(plain, 'fx.TestFactory');
    expect(queues(plain.world, 1, [f1.id])[0]?.maxEntries).toBe(3);
    const wide = aWorld({ money: 100000, queueLimit: 15 });
    const f2 = at(wide, 'fx.TestFactory');
    expect(queues(wide.world, 1, [f2.id])[0]?.maxEntries).toBe(15);
  });

  it.each([0, -1, 2.5, Number.NaN])('rejects queueLimit %s when the world is created', (bad) => {
    expect(() => aWorld({ queueLimit: bad })).toThrow(/queueLimit/);
  });
});

describe('the hash', () => {
  const hashOf = (queueLimit?: number): number => {
    const a = aWorld({ seed: 4, ...(queueLimit === undefined ? {} : { queueLimit }) });
    at(a, 'fx.TestFactory');
    a.step(3);
    return a.world.hash();
  };

  it('a game that sets a limit hashes differently from one that does not, and two limits hash differently from each other', () => {
    expect(hashOf(15)).not.toBe(hashOf());
    expect(hashOf(15)).not.toBe(hashOf(16));
  });
});

describe('scenarios and replays carry the limit', () => {
  const load = (name: string): ScenarioV2 => {
    const parsed = parseScenario(readFileSync(join(__dirname, '../../scenarios/synthetic', `${name}.json`), 'utf8'));
    if (parsed.scenario === null) throw new Error(JSON.stringify(parsed.errors));
    return parsed.scenario as ScenarioV2;
  };
  const opts = () => ({ content: compileContent(baseARuleset()), parts: baseAParts });

  it('queue-limit-15 accepts all twelve; queue-limit-default refuses from the 10th', () => {
    const wide = runScenario(load('queue-limit-15'), opts());
    const dflt = runScenario(load('queue-limit-default'), opts());
    expect(wide.checks.every((c) => c.ok)).toBe(true);
    expect(dflt.checks.every((c) => c.ok)).toBe(true);
    expect(wide.eventCounts.productionQueued).toBe(12);
    expect(dflt.eventCounts.productionQueued).toBe(9);
    expect(dflt.eventCounts.commandRejected).toBe(3);
    expect(wide.finalHash).not.toBe(dflt.finalHash);
  });

  it('the validator accepts queueLimit at schema 5 only, and only a positive integer', () => {
    const sc = load('queue-limit-15');
    expect(parseScenario(JSON.stringify(sc)).errors).toEqual([]);
    expect(parseScenario(JSON.stringify({ ...sc, schema: 'gen.scenario/4' })).errors.map((e) => e.path)).toContain('queueLimit');
    expect(parseScenario(JSON.stringify({ ...sc, queueLimit: 0 })).errors.map((e) => e.path)).toContain('queueLimit');
    expect(parseScenario(JSON.stringify({ ...sc, queueLimit: 2.5 })).errors.map((e) => e.path)).toContain('queueLimit');
  });

  it('a command log of a game with a limit, replayed with the start settings the world reports, gives the same hashes; without them, it does not', () => {
    const sc = load('queue-limit-15');
    let log: ReturnType<typeof logToScenarioCommands> = [];
    let settings: ReturnType<typeof startSettingsOf> = {};
    const first = runScenario(sc, {
      ...opts(),
      onTick: (tick, world) => { if (tick === sc.run.maxTicks) { log = logToScenarioCommands(world.commandLog(), (p) => (p === 1 ? 'usa' : 'china')); settings = startSettingsOf(world); } },
    });
    expect(settings).toEqual({ queueLimit: 15 });
    const { queueLimit: _gone, ...bare } = sc;
    void _gone;
    const replayed = runScenario({ ...bare, ...settings, commands: log, hashes: undefined } as ScenarioV2, opts());
    expect(replayed.finalHash).toBe(first.finalHash);
    const lost = runScenario({ ...bare, commands: log, hashes: undefined } as ScenarioV2, opts());
    expect(lost.finalHash).not.toBe(first.finalHash);
  });
});

describe('tuning overlay (gen.overlay/1)', () => {
  const overlay = (value: number): OverlayV1 => ({
    schema: 'gen.overlay/1', id: 'queue', label: 'Longer factory queue', targets: { pack: 'fixture:baseA', schema: '^3' },
    patches: [{ op: 'set', kind: 'objects', entry: 'fx.TestFactory', path: 'components[key=production].config.maxQueueEntries', value }],
  });

  it('a start overlay sets one object\'s MaxQueueEntries; the other producers keep theirs', () => {
    const started = overlayRuleset(baseARuleset(), [overlay(6)]);
    if (!started.ok) throw new Error(JSON.stringify(started.errors));
    const a = aWorld({ money: 100000, ruleset: started.input });
    const f = at(a, 'fx.TestFactory');
    const other = at(a, 'fx.BurstFactory', 600, 300);
    trainN(a, f, 'fx.Plain', 7);
    trainN(a, other, 'fx.Triple', 10);
    a.step(1);
    expect(f.slots.production?.entries()).toHaveLength(6);
    expect(other.slots.production?.entries()).toHaveLength(9);
  });

  it('an overlay value that is not a number is refused when the stack is applied, not at queue time', () => {
    const bad = { ...overlay(6), patches: [{ op: 'set', kind: 'objects', entry: 'fx.TestFactory', path: 'components[key=production].config.maxQueueEntries', value: 'ten' }] } as OverlayV1;
    expect(overlayRuleset(baseARuleset(), [bad]).ok).toBe(false);
  });

  it('the field is start-stack only: a live overlay.apply of it is classified restart (the production module reads its config at creation)', () => {
    expect(classifyLiveField('objects', 'components[].config.maxQueueEntries', 'production')).toBe('restart');
  });
});
