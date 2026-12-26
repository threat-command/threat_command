// Every committed `fixture:gla` phase 0 scenario, run in-process: all expectations and recorded hashes hold. Then each new check kind with a wrong expectation, which must fail
// (the M4 rule: a check that cannot fail proves nothing), and the validator's refusal of a v5 feature in an older document.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import { SCENARIO_CHECK_KINDS_GLA, SCENARIO_COMMAND_TYPES_GLA, validateScenario } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { glaParts, glaRuleset } from '../fixtures/glaEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const all = readdirSync(root).filter((f) => f.startsWith('gla-p0-') && f.endsWith('.json')).map((f) => ({ file: f, sc: load(f) }));
const content = compileContent(glaRuleset());
const run = (sc: ScenarioV2) => runScenario(sc, { content, parts: glaParts });

describe('fixture:gla scenarios (in-process)', () => {
  it('finds the five phase 0 scenarios', () => {
    expect(all.map((s) => s.file).sort()).toEqual(['gla-p0-checks.json', 'gla-p0-infiltrate.json', 'gla-p0-sneak-attack.json', 'gla-p0-tunnels.json', 'gla-p0-variation.json']);
  });

  it.each(all.map((s) => [s.file, s.sc] as const))('%s: every expectation and recorded hash holds', (_file, sc) => {
    const r = run(sc);
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick hashes', () => {
    for (const { sc } of all) {
      const a = runScenario(sc, { content, parts: glaParts, hashEvery: 1 });
      const b = runScenario(sc, { content, parts: glaParts, hashEvery: 1 });
      expect(b.hashes.values).toEqual(a.hashes.values);
    }
  });
});

describe('each new check kind can fail', () => {
  const checks = load('gla-p0-checks.json');
  const tunnels = load('gla-p0-tunnels.json');
  const variation = load('gla-p0-variation.json');
  const only = (sc: ScenarioV2, ...cs: ScenarioCheck[]): ScenarioV2 => ({ ...sc, expect: cs, hashes: undefined }) as ScenarioV2;
  const verdict = (sc: ScenarioV2): boolean[] => run(sc).checks.map((c) => c.ok);

  it('contained: inside / not inside, both ways', () => {
    expect(verdict(only(tunnels, { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 800 }))).toEqual([true]);
    expect(verdict(only(tunnels, { check: 'contained', ref: 'r1', in: 'tunnels', is: false, atTick: 800 }))).toEqual([false]);
    expect(verdict(only(tunnels, { check: 'contained', ref: 'r11', in: 'tunnels', atTick: 800 }))).toEqual([false]);
    expect(verdict(only(tunnels, { check: 'contained', ref: 'r1', in: 'tunnels', atTick: 1000 }))).toEqual([false]); // after the cave-in r1 is dead, the series is unavailable
  });

  it('tunnel: count and max', () => {
    expect(verdict(only(tunnels, { check: 'tunnel', player: 'gla', count: 10, atTick: 800 }))).toEqual([true]);
    expect(verdict(only(tunnels, { check: 'tunnel', player: 'gla', count: 9, atTick: 800 }))).toEqual([false]);
    expect(verdict(only(tunnels, { check: 'tunnel', player: 'gla', max: 10 }))).toEqual([true]);
    expect(verdict(only(tunnels, { check: 'tunnel', player: 'gla', max: 11 }))).toEqual([false]);
  });

  it('disguise: the enemy is fooled after 60 ticks, the owner never, nobody before', () => {
    expect(verdict(only(checks, { check: 'disguise', viewer: 'usa', ref: 'truck', as: 'fx.Tank', atTick: 70 }))).toEqual([true]);
    expect(verdict(only(checks, { check: 'disguise', viewer: 'usa', ref: 'truck', as: 'fx.Tank', atTick: 30 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'disguise', viewer: 'gla', ref: 'truck', as: 'fx.Tank', atTick: 70 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'disguise', viewer: 'usa', ref: 'truck', as: 'fx.Crusader', atTick: 70 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'disguise', viewer: 'usa', ref: 'truck', as: null, atTick: 70 }))).toEqual([false]);
  });

  it('setFlag: weapon and armour flags, on and off', () => {
    expect(verdict(only(checks, { check: 'setFlag', ref: 'reb', set: 'weapon', flag: 'playerUpgrade', is: true, atTick: 10 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'setFlag', ref: 'reb', set: 'armor', flag: 'playerUpgrade', is: false, atTick: 40 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'setFlag', ref: 'reb', set: 'weapon', flag: 'crateUpgradeOne', is: true, atTick: 40 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'setFlag', ref: 'reb', set: 'weapon', flag: 'crateUpgradeOne', is: false, atTick: 40 }))).toEqual([true]);
  });

  it('rider: the right template, none, and a wrong one', () => {
    expect(verdict(only(checks, { check: 'rider', ref: 'bike', template: 'fxg.Rebel' }))).toEqual([true]);
    expect(verdict(only(checks, { check: 'rider', ref: 'bike', template: null }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'rider', ref: 'bike', template: 'fxg.Terrorist' }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'rider', ref: 'truck', template: 'fxg.Rebel' }))).toEqual([false]);
  });

  it('exists: count, min and max', () => {
    expect(verdict(only(variation, { check: 'exists', template: 'fxg.Technical', player: 'gla', count: 0 }))).toEqual([true]);
    expect(verdict(only(variation, { check: 'exists', template: 'fxg.Technical', player: 'gla', count: 6 }))).toEqual([false]); // the parent is never made
    expect(verdict(only(checks, { check: 'exists', template: 'fxg.Rebel', player: 'gla', min: 2, max: 2 }))).toEqual([true]);
    expect(verdict(only(checks, { check: 'exists', template: 'fxg.Rebel', player: 'gla', min: 3 }))).toEqual([false]);
    expect(verdict(only(checks, { check: 'exists', template: 'fxg.Rebel', player: 'usa', max: 1 }))).toEqual([true]);
  });
});

describe('gen.scenario/5 in the validator', () => {
  const sc = load('gla-p0-sneak-attack.json');
  it('lists the new commands and checks (the names the plan fixes)', () => {
    expect([...SCENARIO_COMMAND_TYPES_GLA]).toEqual(['enterAndCollide', 'specialPowerConstruct', 'specialPowerConstructShortcut']);
    expect([...SCENARIO_CHECK_KINDS_GLA]).toEqual(['contained', 'tunnel', 'disguise', 'setFlag', 'rider', 'exists']);
  });

  it('a /4 document may not use them', () => {
    const v4 = { ...sc, schema: 'gen.scenario/4' };
    const errors = validateScenario(v4).errors.map((e) => e.path);
    expect(errors).toContain('commands[1].type');
    expect(errors).toContain('expect[0].check');
    expect(validateScenario(sc).errors).toEqual([]);
  });

  it('checks the fields of each new check and command', () => {
    const bad = (patch: Record<string, unknown>, field: 'expect' | 'commands'): string[] =>
      validateScenario({ ...sc, [field]: [patch], hashes: undefined }).errors.map((e) => e.path);
    expect(bad({ check: 'tunnel', player: 'gla' }, 'expect')).toEqual(['expect[0].count']);
    expect(bad({ check: 'tunnel', player: 'gla', count: 1, max: 2 }, 'expect')).toEqual(['expect[0].count']);
    expect(bad({ check: 'contained', ref: 'cc', in: 'nowhere' }, 'expect')).toEqual(['expect[0].in']);
    expect(bad({ check: 'setFlag', ref: 'cc', set: 'speed', flag: 'x', is: true }, 'expect')).toEqual(['expect[0].set']);
    expect(bad({ check: 'exists', template: 'fx.Tank', player: 'gla' }, 'expect')).toEqual(['expect[0].count']);
    expect(bad({ check: 'disguise', viewer: 'usa', ref: 'cc', atTick: 1 }, 'expect')).toEqual(['expect[0].as']);
    expect(bad({ tick: 1, player: 'gla', type: 'enterAndCollide', objects: ['cc'], target: 'cc', kind: 'fly' }, 'commands')).toEqual(['commands[0].kind']);
    expect(bad({ tick: 1, player: 'gla', type: 'specialPowerConstruct', objects: ['cc'], power: 'fxg.PowerSneak' }, 'commands')).toEqual(['commands[0].pos']);
  });
});
