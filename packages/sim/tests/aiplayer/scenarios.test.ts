// The synthetic skirmish AI scenarios (scenarioFiles.ts), as committed JSON: each is the generated one (UPDATE_SCENARIOS=1 rewrites the files and records their hashes),
// every expectation and recorded hash holds, the same scenario twice gives the same per-tick hashes, and the match scenarios have command-replay twins: the logged
// `source: 'ai'` commands replayed with the controllers off reproduce the live world hashes.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import type { World } from '../../src';
import { compileContent, logToScenarioCommands, parseScenario, runScenario, scenarioJson, withRecordedHashes } from '../../src';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';
import { scenarioFiles } from './scenarioFiles';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const content = compileContent(skirmishRuleset());
const update = process.env.UPDATE_SCENARIOS === '1';
const generated = scenarioFiles();
const names = Object.keys(generated);
const REPLAYED = ['m6-ai-usa-china-normal', 'm6-ai-victory', 'determinism-m6'] as const;
const file = (n: string): string => join(root, `${n}.json`);
const load = (n: string): ScenarioV2 => parseScenario(readFileSync(file(n), 'utf8')).scenario as ScenarioV2;

/** The scenario with its hashes recorded from a live run. */
function recorded(sc: ScenarioV2): ScenarioV2 {
  return withRecordedHashes(sc, runScenario(sc, { content, parts: skirmishParts })) as ScenarioV2;
}

/** The replay twin of a live scenario: its command log, controllers off, the live world hashes. */
function twinOf(live: ScenarioV2): ScenarioV2 {
  let log: ReturnType<World['commandLog']> = [];
  runScenario(live, { content, parts: skirmishParts, onTick: (t, w) => { if (t === live.run.maxTicks) log = w.commandLog(); } });
  const { controllers: _c, ...worldHashes } = live.hashes as NonNullable<ScenarioV2['hashes']>;
  void _c;
  const index = new Map(live.players.map((p, i) => [i + 1, p.id]));
  return {
    ...live,
    id: `${live.id}-replay`,
    description: `The command log of ${live.id} replayed with the controllers off (commands with source ai included): the same world hashes. Regenerate with UPDATE_SCENARIOS=1 on tests/aiplayer/scenarios.test.ts.`,
    run: { maxTicks: live.run.maxTicks, controllers: 'off' },
    commands: logToScenarioCommands(log, (i) => index.get(i) ?? 'a'),
    expect: [{ check: 'event', type: 'aiCounter', count: 0 }],
    hashes: { every: worldHashes.every, values: [...worldHashes.values] },
  };
}

if (update) {
  for (const n of names) writeFileSync(file(n), scenarioJson(recorded(generated[n] as ScenarioV2)));
  for (const n of REPLAYED) writeFileSync(file(`${n}-replay`), scenarioJson(twinOf(load(n))));
}

describe('synthetic skirmish AI scenarios', () => {
  it('there are ten live scenarios', () => {
    expect(names).toEqual(['m6-a-ai-opening-n', 'm6-a-ai-waves-e', 'm6-a-ai-waves-n', 'm6-a-ai-waves-h', 'm6-a-ai-difficulty', 'm6-a-ai-rebuild', 'm6-ai-usa-china-normal', 'm6-ai-hard-vs-easy', 'm6-ai-victory', 'determinism-m6']);
  });

  it.each(names)('%s: the committed file is the generated scenario (hashes aside)', (n) => {
    const { hashes: _h, ...onDisk } = load(n);
    const { hashes: _g, ...gen } = generated[n] as ScenarioV2;
    void _h;
    void _g;
    expect(onDisk).toEqual(gen);
    expect(load(n).hashes?.values.length ?? 0).toBeGreaterThan(0);
  });

  it.each(names)('%s: every expectation and recorded hash holds', (n) => {
    const sc = load(n);
    const r = runScenario(sc, { content, parts: skirmishParts });
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(0);
    expect(r.controllerHashes.some((h) => h !== '00000000')).toBe(true);
  });

  it.each(names)('%s: run twice gives identical per-tick world and controller hashes', (n) => {
    const sc = load(n);
    const a = runScenario(sc, { content, parts: skirmishParts, hashEvery: 25 });
    const b = runScenario(sc, { content, parts: skirmishParts, hashEvery: 25 });
    expect(b.hashes.values).toEqual(a.hashes.values);
    expect(b.controllerHashes).toEqual(a.controllerHashes);
    expect(b.finalHash).toBe(a.finalHash);
  });
});

describe.each(REPLAYED)('%s: command-replay equivalence', (n) => {
  it("the replay twin is the checked-in file and has the live run's world hashes", () => {
    const twin = twinOf(load(n));
    expect(load(`${n}-replay`)).toEqual(twin);
    expect(twin.hashes?.values).toEqual(load(n).hashes?.values);
  });

  it('replaying the logged ai commands with no controller reproduces the world; the commands are source ai', () => {
    const twin = load(`${n}-replay`);
    expect(twin.run.controllers).toBe('off');
    expect(twin.commands.filter((c) => c.source === 'ai').length).toBeGreaterThan(20);
    const r = runScenario(twin, { content, parts: skirmishParts });
    expect(r.hashCheck?.ok).toBe(true);
    expect(r.ok).toBe(true);
    expect(r.controllerHashes.every((h) => h === '00000000')).toBe(true);
  });
});
