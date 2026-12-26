// Milestone 7 WP-A on the runner: the scenario file forms (inline overlays, overlay files by path, `--overlay`), the refusals of a bad stack, `liveContent` in the
// result, the replay of a log that contains `overlay.apply`, and the Tomahawk's predicted first-shot difference (stock pack).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { OverlayV1, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, logToScenarioCommands, runScenario } from '../../src';
import { havePacks, kitFor, load, repo, run, withoutOverlays } from './m7';

describe('m7 scenarios on the runner', () => {
  it('the live-damage scenario reports one liveContent row at the tick of the apply', () => {
    const r = run(load('synthetic', 'm7-live-damage'));
    expect(r.liveContent).toEqual([{ tick: 100, stackHash: expect.stringMatching(/^[0-9a-f]{8}$/), liveDiffHash: expect.stringMatching(/^[0-9a-f]{8}$/) }]);
    expect(run(load('synthetic', 'm7-live-damage-base')).liveContent).toEqual([]);
  });

  it('a scenario with overlays but no ruleset to compile them from says so', () => {
    const sc = load('synthetic', 'm7-cost-overlay');
    const kit = kitFor('fixture:base');
    expect(() => runScenario(sc, { content: compileContent(kit.ruleset), parts: kit.parts })).toThrow(/RunOptions\.ruleset/);
  });

  it('a path in `overlays` that was not provided is named, and a stack that does not apply stops the run with the issue and its full path', () => {
    const sc = load('synthetic', 'm7-cost-overlay');
    const kit = kitFor('fixture:base');
    const content = compileContent(kit.ruleset);
    expect(() => runScenario({ ...sc, overlays: ['content/overlays/nope.json'] }, { content, ruleset: kit.ruleset, parts: kit.parts })).toThrow(/overlay "content\/overlays\/nope\.json" was not provided/);
    const bad: OverlayV1 = {
      schema: 'gen.overlay/1', id: 'bad', label: 'bad', targets: { pack: 'fixture:base', schema: '^3' },
      patches: [{ op: 'set', kind: 'objects', entry: 'fx.Tank', path: 'weaponSets[key=nope].weapons[slot=primary].ref', value: 'fx.TankGun' }],
    };
    expect(() => runScenario({ ...sc, overlays: [bad] }, { content, ruleset: kit.ruleset, parts: kit.parts })).toThrow(/no-such-item.*weaponSets\[key=nope\]\.weapons\[slot=primary\]\.ref/s);
  });

  it('`overlays` entries may be file paths (resolved by the caller) and `RunOptions.overlays` appends, as the CLI\'s --overlay does', () => {
    const inline = load('synthetic', 'm7-cost-overlay');
    const kit = kitFor('fixture:base');
    const file = JSON.parse(readFileSync(join(repo, 'packages/sim/tests/fixtures/overlays/m7-cost-fx.json'), 'utf8')) as OverlayV1;
    const content = compileContent(kit.ruleset);
    const viaPath = runScenario({ ...inline, overlays: ['packages/sim/tests/fixtures/overlays/m7-cost-fx.json'] }, { content, ruleset: kit.ruleset, parts: kit.parts, overlayFiles: { 'packages/sim/tests/fixtures/overlays/m7-cost-fx.json': file } });
    const viaOption = runScenario(withoutOverlays(inline), { content, ruleset: kit.ruleset, parts: kit.parts, overlays: [file] });
    const direct = run(inline);
    expect(viaPath.finalHash).toBe(direct.finalHash);
    expect(viaOption.finalHash).toBe(direct.finalHash);
    expect(viaPath.contentHash).toBe(direct.contentHash);
  });

  it('a scenario with an empty overlay stack is today\'s path: the base twin\'s content hash and hashes', () => {
    const base = load('synthetic', 'm7-cost-base');
    const r = run({ ...base, overlays: [] });
    expect(r.contentHash).toBe(run(base).contentHash);
    expect(r.hashes.values).toEqual(base.hashes?.values);
  });

  it('replays: the command log of a run with an overlay.apply, turned back into scenario commands, gives the same hashes', () => {
    const sc = load('synthetic', 'm7-live-damage');
    const kit = kitFor('fixture:mini');
    let log: ReturnType<typeof logToScenarioCommands> = [];
    const first = runScenario(sc, {
      content: compileContent(kit.ruleset), ruleset: kit.ruleset, parts: kit.parts,
      onTick: (tick, world) => {
        if (tick === sc.run.maxTicks) log = logToScenarioCommands(world.commandLog(), (p) => (p === 1 ? 'usa' : 'china'));
      },
    });
    expect(log.filter((c) => c.type === 'overlay.apply')).toEqual([expect.objectContaining({ tick: 100, type: 'overlay.apply', player: 'usa', stack: sc.commands.find((c) => c.type === 'overlay.apply')?.stack })]);
    const replay = runScenario({ ...sc, commands: log, hashes: undefined } as ScenarioV2, { content: compileContent(kit.ruleset), ruleset: kit.ruleset, parts: kit.parts });
    expect(replay.hashes.values).toEqual(first.hashes.values);
    expect(replay.finalHash).toBe(first.finalHash);
  });
});

describe.skipIf(!havePacks && process.env.GEN_REAL_REQUIRED !== '1')('the Tomahawk: the predicted first-shot difference (stock pack)', () => {
  it('range x 1.15 moves the first missile 33 ticks sooner: 31.1 units of missing reach at one unit per tick, plus two ticks to reach speed', () => {
    const firstShot = (name: string): number => {
      const sc = { ...load('zh', name), run: { maxTicks: 120 }, expect: [], hashes: undefined } as ScenarioV2;
      const kit = kitFor('zh-rules');
      let tick = -1;
      const gate = JSON.parse(readFileSync(join(repo, 'content/overlays/m7-gate.json'), 'utf8')) as OverlayV1;
      runScenario(sc, {
        content: compileContent(kit.ruleset), ruleset: kit.ruleset, parts: kit.parts, overlayFiles: { 'content/overlays/m7-gate.json': gate },
        onEvents: (events, t) => { if (tick < 0 && events.some((e) => e.type === 'weaponFired')) tick = t; },
      });
      return tick;
    };
    const base = firstShot('m7-tomahawk-range-base');
    const overlay = firstShot('m7-tomahawk-range');
    expect(overlay).toBe(43);
    expect(base - overlay).toBe(33);
    // the arithmetic: gap 440 - 18.028 - 43.409 = 378.56, stock reach 350 - 2.5; the Tomahawk drives 31.06 units at 1 per tick (+2 ticks of ramp)
    expect(Math.round(440 - Math.sqrt(15 * 15 + 10 * 10) - Math.sqrt(27 * 27 + 34 * 34) - 347.5)).toBe(31);
  });
});
