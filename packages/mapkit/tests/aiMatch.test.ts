// Gate S1 criterion 4 (docs/plans/maps-2050.md 9.1): the fixture AI against itself on a generated map, headless, through the sim's own skirmish setup.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../src';
import { factionOpts, gameMismatch, runAiMatch, setupAiMatch } from '../cli/mapAi';
import { compiledOf, folderOf, palette, palette2050 } from './helpers';

describe('AI vs AI on a generated 2-player map', () => {
  it('both sides build their base inside InnerPerimeter, deliver supply, march the generated paths and reach the other\'s OuterPerimeter, with no unit stuck', async () => {
    const report = runAiMatch(await compiledOf(1), { minutes: 15 });
    expect(report.gate.failures).toEqual([]);
    for (const p of report.players) {
      expect(p.structuresBuilt).toBeGreaterThanOrEqual(2);
      expect(p.peakStructuresInInner).toBeGreaterThanOrEqual(3);
      expect(p.moneyEarned).toBeGreaterThan(0);
      expect(p.onPath.center + p.onPath.flank + p.onPath.backdoor).toBeGreaterThan(0);
      expect(p.reachedEnemyOuterAt).not.toBeNull();
      expect(p.reachedEnemyOuterAt as number).toBeLessThanOrEqual(15 * 60);
    }
    expect(report.stuck).toBe(0);
  }, 120_000);

  it('the harness can fail: a map with no AI paths sends no attacker along one', async () => {
    const f = folderOf(1);
    const noLanes = await compile({ ...f, doc: { ...f.doc, ai: { ...f.doc.ai, lanes: [] } } }, { palette });
    const report = runAiMatch(noLanes, { minutes: 6 });
    expect(report.gate.ok).toBe(false);
    for (const p of report.players) expect(p.onPath.center + p.onPath.flank + p.onPath.backdoor).toBe(0);
  }, 120_000);
});

describe('AI vs AI on the 4-player hero map Ashgrove (2050)', () => {
  it('measures every seat, not just the first two: players 3 and 4 have attacker samples, and a reached perimeter names the enemy it belongs to', async () => {
    const dir = resolve(__dirname, '../../../content/maps/core/ashgrove');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    const c = await compile(await decodeFolder(files), { palette: palette2050 });
    // No single seat is promised an open path in a four-way free-for-all, so no seat is pinned: what is asked is that some seat beyond the first two marches (that is what the harness has to measure).
    // Measured 2026-12-22, 15 minutes, seeds 61 to 66: seat 3 arrives on 3 of 6, both before and after the AI learned to answer raiders from an army that is away (2c3863f7d, which moved which seeds those are);
    // seat 4 arrives on 6 of 6, and at least 2 seats arrive on every seed.
    const report = runAiMatch(c, { game: '2050', minutes: 15, seed: 64 });
    expect(report.players.map((p) => p.player)).toEqual([1, 2, 3, 4]);
    for (const p of report.players.slice(2)) expect(p.attackerSamples).toBeGreaterThan(0);
    const marched = report.players.filter((p) => p.reachedEnemyOuterAt !== null);
    expect(marched.length).toBeGreaterThanOrEqual(2);
    for (const p of marched) expect([1, 2, 3, 4]).toContain(p.reachedEnemy);
    expect(report.players.slice(2).some((p) => p.reachedEnemyOuterAt !== null), 'a seat beyond the first two marched').toBe(true);
  }, 360_000); // ~95s alone, ~200s under full-suite load
});

describe('maps:ai faction choice', () => {
  it('a 2050 gate mirrors player 1\'s faction by default; alternate and an explicit list opt out', async () => {
    expect(factionOpts(undefined, '2050')).toEqual({ mirror: true });
    expect(factionOpts('same', 'fixture')).toEqual({ mirror: true });
    expect(factionOpts(undefined, 'fixture')).toEqual({});
    expect(factionOpts('alternate', '2050')).toEqual({});
    expect(factionOpts('a,b', '2050')).toEqual({ factions: ['a', 'b'] });
    const dir = resolve(__dirname, '../../../content/maps/core/ashgrove');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    const c = await compile(await decodeFolder(files), { palette: palette2050 });
    const mirrored = setupAiMatch(c, { game: '2050', mirror: true });
    expect(mirrored.ids.map(mirrored.factionOf)).toEqual(Array(mirrored.ids.length).fill(mirrored.factionOf(1)));
    const plain = setupAiMatch(c, { game: '2050' });
    expect(new Set(plain.ids.map(plain.factionOf)).size).toBeGreaterThan(1);
  }, 60_000);
});

describe('maps:ai game guard', () => {
  it('refuses a fixture map under --game 2050 (core/s1-first-light has fx.SupplyDock, so it read as "no supply") and the reverse; matching games pass', () => {
    const dir = resolve(__dirname, '../../../content/maps/core');
    const metaGame = (slug: string): string => (JSON.parse(readFileSync(join(dir, slug, 'map.json'), 'utf8')) as { meta: { game: string } }).meta.game;
    expect(metaGame('s1-first-light')).toBe('fixture');
    expect(metaGame('ashgrove')).toBe('u2050');
    expect(gameMismatch('fixture', '2050')).toContain('--game fixture');
    expect(gameMismatch('u2050', 'fixture')).toContain('--game 2050');
    expect(gameMismatch('fixture', 'fixture')).toBeNull();
    expect(gameMismatch('u2050', '2050')).toBeNull();
  });
});
