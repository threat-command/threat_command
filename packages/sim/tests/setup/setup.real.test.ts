// Skirmish setup on solar.io's stock data (Milestone 5 WP-D acceptance 4): `m5-d-skirmish-start` passes on Tournament Desert through the
// CLI, and `spawnMapObjects` makes exactly the objects an independent count of the map and ruleset files says it should.
// Skipped without packs (`GEN_PACKS`, `GEN_MAPS_PACKS`); `GEN_REAL_REQUIRED=1` turns "no packs" into a failure.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compileContent, createSim, realParts, rulesetFromFiles, skirmishPlayerSetups, spawnMapObjects, startSkirmish } from '../../src';
import { PACKS_DIR, loadStockMap, stockMapAvailable } from '../fixtures/stock';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const FILE = join(ROOT, 'packages/sim/scenarios/zh/m5-d-skirmish-start.json');
const have = stockMapAvailable('tournament-desert') && existsSync(join(PACKS_DIR, 'zh-rules', 'rules', 'objects.json'));
if (!have && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`no zh-rules and zh-maps pack under ${PACKS_DIR} (GEN_MAPS_PACKS)`);

const rules = (kind: string): { entries: unknown[] } => JSON.parse(readFileSync(join(PACKS_DIR, 'zh-rules', 'rules', `${kind}.json`), 'utf8')) as { entries: unknown[] };
const FILES = ['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData'];

describe.skipIf(!have)('skirmish setup on Tournament Desert', () => {
  it('SR1: the scenario passes through the CLI, twice with the same output', () => {
    const run = () => spawnSync(process.execPath, ['--import', 'tsx', join(ROOT, 'packages/sim/cli/scenario.ts'), FILE, '--packs', PACKS_DIR], { cwd: ROOT, encoding: 'utf8' });
    const a = run();
    expect(a.stderr).toBe('');
    expect(a.status).toBe(0);
    expect(a.stdout).toContain('PASS  zh.m5-d-skirmish-start');
    expect(run().stdout).toBe(a.stdout);
  }, 120_000);

  it('SR2: spawnMapObjects creates what a count of the map file and the ruleset kinds says (36 of 580), and no tree', async () => {
    const { map, doc } = await loadStockMap('tournament-desert');
    const content = compileContent(rulesetFromFiles(Object.fromEntries(FILES.map((k) => [k, rules(k)]))));
    const parts = realParts(map, content);
    const world = createSim({ seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'zh.FactionAmerica', color: 1 }], factories: parts.factories, services: parts.services });
    parts.bind?.(world);
    const report = spawnMapObjects(world, map);

    // the independent count: the placement list of map.json against each object's `kinds` in objects.json
    const kinds = new Map((rules('objects').entries as { id: string; kinds: string[] }[]).map((o) => [o.id, o.kinds]));
    const spawned = doc.objects.filter((o) => ['supplySource', 'structure', 'vehicle', 'infantry', 'aircraft', 'boat'].some((k) => kinds.get(o.object)?.includes(k)));
    expect(doc.objects).toHaveLength(580);
    expect(spawned).toHaveLength(36);
    expect(report.created).toHaveLength(36);
    expect(Object.values(report.byKind).reduce((a, b) => a + b, 0)).toBe(36);
    expect(Object.values(report.skipped).reduce((a, b) => a + b, 0)).toBe(544);
    expect(report.byKind.supplySource).toBe(16); // 4 SupplyDock + 12 SupplyPileSmall
    const templates = world.objects().map((o) => o.template.id);
    expect(templates.filter((t) => /Tree|Bush|Amb_/.test(t))).toEqual([]);
    expect(templates.filter((t) => t === 'zh.SupplyDock')).toHaveLength(4);
    // creation order is file order
    expect(report.created.map((id) => world.get(id)?.template.id)).toEqual(spawned.map((o) => o.object));
  }, 120_000);

  it('SR3: both start buildings stand on their waypoints and each dozer is inside the start ring, whatever findPositionAround does', async () => {
    const { map } = await loadStockMap('tournament-desert');
    const content = compileContent(rulesetFromFiles(Object.fromEntries(FILES.map((k) => [k, rules(k)]))));
    const parts = realParts(map, content);
    const slots = [{ index: 1, faction: 'zh.FactionAmerica', color: 1 }, { index: 2, faction: 'zh.FactionChina', color: 2 }];
    const world = createSim({ seed: 1, content: parts.content ?? content, map, players: skirmishPlayerSetups(content, slots), factories: parts.factories, services: parts.services });
    parts.bind?.(world);
    const started = startSkirmish(world, [{ player: 1, faction: 'zh.FactionAmerica', start: 1 }, { player: 2, faction: 'zh.FactionChina', start: 2 }]);
    const cc = started.map((s) => world.get(s.building as number)!);
    expect(cc.map((o) => [o.template.id, Math.round(o.pos.x * 100) / 100, Math.round(o.pos.y * 100) / 100])).toEqual([
      ['zh.AmericaCommandCenter', 1004.83, 583.63], ['zh.ChinaCommandCenter', 1010.81, 2102.69],
    ]);
    // USA: radius sqrt(60^2 + 70^2 + 24.5^2) = 95.39, ring 66.8 .. 124.0 below the start; China: radius 88.8, ring 62.2 .. 115.4
    const rings = [{ x: 1004.83, y: 583.63 - 47.7, min: 66.8, max: 124.0 }, { x: 1010.81, y: 2102.69 - 44.4, min: 62.2, max: 115.4 }];
    started.forEach((s, i) => {
      expect(s.units).toHaveLength(1);
      const u = world.get(s.units[0] as number)!;
      const d = Math.hypot(u.pos.x - rings[i]!.x, u.pos.y - rings[i]!.y);
      expect(d).toBeGreaterThanOrEqual(rings[i]!.min - 0.5);
      expect(d).toBeLessThanOrEqual(rings[i]!.max + 0.5);
    });
  }, 120_000);
});
