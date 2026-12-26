// Every committed `fixture:gla` WP-B scenario (scenarios/synthetic/gla-b-*), run in-process: all expectations and the recorded hashes hold, and a re-run has identical per-tick hashes. Then a wrong
// expectation on three of them, which must fail (a check that cannot fail proves nothing).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ScenarioCheck, ScenarioV2 } from '@threat-command/packs/sim';
import { compileContent, parseScenario, runScenario } from '../../src';
import { glaParts, glaRuleset } from '../fixtures/glaEngine';

const root = fileURLToPath(new URL('../../scenarios/synthetic', import.meta.url));
const load = (f: string): ScenarioV2 => parseScenario(readFileSync(join(root, f), 'utf8')).scenario as ScenarioV2;
const all = readdirSync(root).filter((f) => f.startsWith('gla-b-') && f.endsWith('.json')).sort().map((f) => ({ file: f, sc: load(f) }));
const content = compileContent(glaRuleset());
const run = (sc: ScenarioV2, hashEvery?: number) => runScenario(sc, { content, parts: glaParts, ...(hashEvery === undefined ? {} : { hashEvery }) });
const only = (sc: ScenarioV2, ...cs: ScenarioCheck[]): ScenarioV2 => ({ ...sc, expect: cs, hashes: undefined }) as ScenarioV2;
const verdict = (sc: ScenarioV2): boolean[] => run(sc).checks.map((c) => c.ok);

describe('fixture:gla WP-B scenarios (in-process)', () => {
  it('finds the nine scenarios', () => {
    expect(all.map((s) => s.file)).toEqual([
      'gla-b-battle-bus.json', 'gla-b-combat-bike.json', 'gla-b-kell-snipe.json', 'gla-b-mob-spawn.json', 'gla-b-mob.json', 'gla-b-toxin-truck.json', 'gla-b-transport-keys.json',
      'gla-b-tunnel-heal.json', 'gla-b-tunnel.json',
    ]);
  });

  it.each(all.map((s) => [s.file, s.sc] as const))('%s: every expectation and recorded hash holds', (_file, sc) => {
    const r = run(sc);
    const failing = [...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [`hashes: ${r.hashCheck.detail}`] : [])];
    expect(failing).toEqual([]);
    expect(r.ok).toBe(true);
    expect(sc.hashes?.values.length ?? 0).toBeGreaterThan(0);
    expect(sc.expect?.length ?? 0).toBeGreaterThan(0);
  });

  it('runs the same twice: identical per-tick hashes', () => {
    for (const { sc } of all) {
      const a = run(sc, 1);
      const b = run(sc, 1);
      expect(b.hashes.values).toEqual(a.hashes.values);
    }
  });
});

describe('a wrong expectation fails', () => {
  it('the tunnel network: a capacity of 11, nine inside after the exit, and the 11th taken in', () => {
    const t = load('gla-b-tunnel.json');
    expect(verdict(only(t, { check: 'tunnel', player: 'gla', count: 11, atTick: 740 }))).toEqual([false]);
    expect(verdict(only(t, { check: 'tunnel', player: 'gla', count: 10, atTick: 850 }))).toEqual([false]);
    expect(verdict(only(t, { check: 'contained', ref: 'r11', in: 'tunnels', atTick: 850 }))).toEqual([false]);
    expect(verdict(only(t, { check: 'event', type: 'commandRejected', count: 2, where: { reason: 'tunnelFull' } }))).toEqual([false]);
  });

  it('the Battle Bus: no second life, a different armour, the wrong delay', () => {
    const b = load('gla-b-battle-bus.json');
    expect(verdict(only(b, { check: 'event', type: 'damaged', count: 1, where: { victim: 'bus', amount: 400 } }))).toEqual([false]);
    expect(verdict(only(b, { check: 'event', type: 'damaged', count: 2, where: { victim: 'bus', amount: 500 } }))).toEqual([false]);
    expect(verdict(only(b, { check: 'interval', from: { event: 'objectDied', where: { victim: 'bus' } }, to: { event: 'objectDestroyed', where: { id: 'bus' } }, min: 0, max: 29 }))).toEqual([false]);
  });

  it('the bike and the snipe: the old rider flag, a bike that stays, a vehicle that stays enemy', () => {
    const k = load('gla-b-combat-bike.json');
    expect(verdict(only(k, { check: 'setFlag', ref: 'bike', set: 'weapon', flag: 'weaponRider2', is: true, atTick: 25 }))).toEqual([false]);
    expect(verdict(only(k, { check: 'exists', template: 'fxgb.Bike', player: 'gla', count: 2, atTick: 150 }))).toEqual([false]);
    const s = load('gla-b-kell-snipe.json');
    expect(verdict(only(s, { check: 'owner', ref: 'tank', is: 'usa', atTick: 60 }))).toEqual([false]);
    expect(verdict(only(s, { check: 'owner', ref: 'tank', is: 'neutral' }))).toEqual([false]);
  });
});
