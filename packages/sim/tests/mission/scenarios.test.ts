// Campaign WU A, the synthetic mission scenarios (docs/plans/campaign.md section 6) on the skirmish fixture: every expectation and recorded hash holds, a run is deterministic,
// and the director's own log replayed with the director off (scenario `run.controllers: "off"`) gives the same world hash at every tick.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import type { World } from '../../src';
import { compileContent, logToScenarioCommands, parseScenario, runScenario, startSettingsOf } from '../../src';
import { skirmishParts, skirmishRuleset } from '../fixtures/skirmishEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const FILES = ['mission-win.json', 'mission-lose.json', 'mission-forged.json'];
const content = compileContent(skirmishRuleset());

describe('the synthetic mission scenarios', () => {
  it.each(FILES)('%s: every expectation and recorded hash holds', (file) => {
    const sc = load(file);
    const r = runScenario(sc, { content, parts: skirmishParts });
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(3);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(5);
    expect(sc.hashes?.controllers?.length ?? 0).toBeGreaterThan(5); // the director's record is hashed
  });

  it('a run is the same twice: per-tick world and controller hashes', () => {
    const sc = load('mission-win.json');
    const a = runScenario(sc, { content, parts: skirmishParts, hashEvery: 1 });
    const b = runScenario(sc, { content, parts: skirmishParts, hashEvery: 1 });
    expect(b.hashes.values).toEqual(a.hashes.values);
    expect(b.controllerHashes).toEqual(a.controllerHashes);
  });

  it('the guarded view runs the whole mission without a write', () => {
    const r = runScenario(load('mission-win.json'), { content, parts: skirmishParts, guardControllers: true });
    expect(r.ok).toBe(true);
  });

  it('the director\'s log, replayed with the director off, gives the same world hash at every tick', () => {
    const live = load('mission-win.json');
    let log: ReturnType<World['commandLog']> = [];
    let settings: ReturnType<typeof startSettingsOf> = {};
    const first = runScenario({ ...live, hashes: undefined } as ScenarioV2, { content, parts: skirmishParts, hashEvery: 1, onTick: (t, w) => { if (t === live.run.maxTicks) { log = w.commandLog(); settings = startSettingsOf(w); } } });
    const aiCommands = log.filter((l) => l.source === 'ai');
    expect(aiCommands.map((l) => l.command.type)).toEqual(expect.arrayContaining(['mission.spawnTeam', 'mission.objective', 'attackMove', 'mission.end']));
    const twin: ScenarioV2 = {
      ...live,
      ...settings,
      id: 'synthetic.mission-win-replay',
      run: { maxTicks: live.run.maxTicks, controllers: 'off' },
      commands: logToScenarioCommands(log, (i) => (i === 0 ? 'a' : i === 1 ? 'a' : i === 2 ? 'b' : 'c')),
      expect: [],
      hashes: undefined,
    } as ScenarioV2;
    const replay = runScenario(twin, { content, parts: skirmishParts, hashEvery: 1 });
    expect(replay.hashes.values).toEqual(first.hashes.values);
    expect(replay.controllerHashes.every((h) => h === '00000000')).toBe(true); // no director, no controller
    expect(first.controllerHashes.some((h) => h !== '00000000')).toBe(true);
  });
});
