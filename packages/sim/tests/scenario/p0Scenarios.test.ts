// Every committed `fixture:skirmish` scenario, run in-process: all expectations and recorded hashes (world and controller) hold (Milestone 6 phase 0).
// They prove the kernel end to end: controllers in step 0, command order and sources, the controller hash, the roster filter, the vision and victory services read
// through the new checks, and command-replay equivalence on the checked-in replay twin. Regenerate the twin with UPDATE_SCENARIOS=1.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import type { World } from '../../src';
import { compileContent, logToScenarioCommands, parseScenario, runScenario, scenarioJson } from '../../src';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const all = readdirSync(root).filter((f) => f.endsWith('.json')).map((f) => ({ file: f, sc: load(f) })).filter(({ file, sc }) => file.startsWith('m6-p0-') && sc.ruleset.pack === 'fixture:skirmish'); // the later m6 scenarios have their own tests (tests/aiplayer/scenarios.test.ts)
const content = compileContent(skirmishRuleset());
const REPLAY = 'm6-p0-controller-replay.json';

describe('fixture:skirmish scenarios (in-process)', () => {
  it('finds the committed phase 0 scenarios and their replay twin', () => {
    // the phase 0 four, and whatever the work packages have added since (m6-a-*, m6-b-* ... are checked by their own tests as well)
    expect(all.map((s) => s.file).sort()).toEqual(expect.arrayContaining(['m6-p0-controller-replay.json', 'm6-p0-controller.json', 'm6-p0-roster.json', 'm6-p0-services.json']));
  });

  it.each(all.map((s) => [s.file, s.sc] as const))('%s: every expectation and recorded hash holds', (_file, sc) => {
    const r = runScenario(sc, { content, parts: skirmishParts });
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(0);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick world and controller hashes', () => {
    for (const { sc } of all) {
      const a = runScenario(sc, { content, parts: skirmishParts, hashEvery: 1 });
      const b = runScenario(sc, { content, parts: skirmishParts, hashEvery: 1 });
      expect(b.hashes.values).toEqual(a.hashes.values);
      expect(b.controllerHashes).toEqual(a.controllerHashes);
      expect(b.finalHash).toBe(a.finalHash);
    }
  });
});

describe('the replay twin of m6-p0-controller (command replay, controllers off)', () => {
  const live = load('m6-p0-controller.json');

  /** The twin made from a live run: its command log, the controllers off, the live run's own world hashes. */
  function makeTwin(): ScenarioV2 {
    let log: ReturnType<World['commandLog']> = [];
    const first = runScenario(live, { content, parts: skirmishParts, onTick: (t, w) => { if (t === live.run.maxTicks) log = w.commandLog(); } });
    const { controllers: _controllers, ...worldHashes } = live.hashes as NonNullable<ScenarioV2['hashes']>;
    void _controllers;
    return {
      ...live,
      id: 'synthetic.m6-p0-controller-replay',
      description: 'The command log of m6-p0-controller replayed with the controllers off (commands with source ai included): the same world hashes. Regenerate with UPDATE_SCENARIOS=1 on tests/scenario/p0Scenarios.test.ts.',
      run: { maxTicks: live.run.maxTicks, controllers: 'off' },
      commands: logToScenarioCommands(log, (i) => (i === 1 ? 'a' : 'b')),
      expect: [
        { check: 'money', player: 'b', is: 2200, atTick: 2 },
        { check: 'event', type: 'productionQueued', min: 2 },
        { check: 'event', type: 'unitProduced', min: 1 },
        { check: 'event', type: 'aiCounter', count: 0 },
      ],
      hashes: { every: first.hashes.every, values: [...worldHashes.values] },
    };
  }

  it('is the checked-in file (UPDATE_SCENARIOS=1 rewrites it), and its world hashes equal the live scenario\'s', () => {
    const twin = makeTwin();
    if (process.env.UPDATE_SCENARIOS === '1') writeFileSync(join(root, REPLAY), scenarioJson(twin));
    expect(load(REPLAY)).toEqual(twin);
    expect(load(REPLAY).hashes?.values).toEqual(live.hashes?.values);
  });

  it('carries the controller\'s commands with source "ai" and no controller runs', () => {
    const twin = load(REPLAY);
    expect(twin.run.controllers).toBe('off');
    const ai = twin.commands.filter((c) => c.source === 'ai');
    expect(ai.length).toBeGreaterThanOrEqual(3); // the gift and at least two trains
    expect(ai[0]).toMatchObject({ tick: 2, player: 'b', type: 'ai.giveMoney', amount: 2200, source: 'ai' });
    expect(twin.commands.filter((c) => c.source === 'ai').every((c) => c.player === 'b')).toBe(true);
    const r = runScenario(twin, { content, parts: skirmishParts });
    expect(r.ok).toBe(true);
    expect(r.controllerHashes.every((h) => h === '00000000')).toBe(true);
  });
});
