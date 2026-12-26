// Our maps in the Zero Hour game (the Custom list): a map generated or retargeted with the `zh` palette plays on the install's own ruleset, headless, through the sim's skirmish
// setup, with the stock skirmish AI: the start buildings and dozers stand, the supply docks the palette places are real Zero Hour supply sources, the AI builds and the harvesters
// deliver. Reads the stock import (EA data, never committed; tests/realData.ts); skipped without it, and GEN_REAL_REQUIRED=1 makes that a failure.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileContent, createSim, fromMapPack, realParts, rulesetFromFiles, skirmishPlayerSetups, spawnMapObjects, startSkirmish } from '@threat-command/sim';
import type { SimEvent, SimContent } from '@threat-command/sim';
import { compile, decodeFolder, generateMap } from '../src';
import type { CompiledMap } from '../src';
import { loadBiome, loadPalette } from '../cli/fixtureHost';
import { StatsTracker } from '../../client/src/ui/endStats';
import { realPacks } from '../../../tests/realData';
import { retargetSource } from '../../../apps/game/src/maps/retarget';
import { GENERATED_PRESETS, settingsOf as presetSettings } from '../../../apps/game/src/data/zhCustomMaps';
import { settingsOf } from './helpers';

const real = realPacks({ label: 'stock rules and skin pack (our maps in Zero Hour)', need: ['zh-rules/rules/objects.json', 'zh-skin/terrain/types.json'], env: ['GEN_MAPS_PACKS'] });
const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'upgrades', 'sciences', 'specialPowers', 'commandSets', 'commands', 'objectCreationLists', 'factions', 'gameData', 'skirmishAi'];

const zh = loadPalette('zh');
const fixture = loadPalette('fixture');

const json = <T>(...parts: string[]): T => JSON.parse(readFileSync(real.path(...parts), 'utf8')) as T;
let contentCache: SimContent | null = null;
const content = (): SimContent => (contentCache ??= compileContent(rulesetFromFiles(Object.fromEntries(KINDS.map((k) => [k, json<{ entries: unknown[] }>('zh-rules', 'rules', `${k}.json`)])))));

const generate = (biomeId: string, seed: number, players: number, palette = zh): Promise<CompiledMap> =>
  compile(generateMap({ settings: settingsOf(seed, { players, size: 'M', biome: biomeId, roads: 'none', water: 'none' }), palette, biome: loadBiome(biomeId) }), { palette });

const worldOf = (c: CompiledMap, seed = 7) => {
  const map = fromMapPack(c.mapInput());
  const parts = realParts(map, content());
  const ids = Array.from({ length: c.map.startPositions.length }, (_, i) => i + 1);
  const faction = (p: number): string => (p % 2 === 1 ? 'zh.FactionAmerica' : 'zh.FactionChina');
  const slots = ids.map((index) => ({ index, faction: faction(index), color: index, type: 'computer' as const }));
  const players = skirmishPlayerSetups(content(), slots, 10000).map((p) => ({ ...p, difficulty: 'normal' as const }));
  const world = createSim({ seed, content: parts.content ?? content(), map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  for (const i of ids) {
    const ctl = parts.controllers?.(i, { difficulty: 'normal' }, world) ?? null;
    if (ctl !== null) world.addController(ctl);
  }
  const spawned = spawnMapObjects(world, map);
  const started = startSkirmish(world, ids.map((p) => ({ player: p, faction: faction(p), start: p })));
  return { world, ids, spawned, started };
};

const supplySources = (w: ReturnType<typeof worldOf>['world']): number => w.objects().filter((o) => o.template.kinds.includes('supplySource')).length;

describe.skipIf(real.skip)('our maps in Zero Hour (zh palette)', () => {
  it('the pack is there', () => expect(real.have, real.reason).toBe(true));

  it('every terrain type and object the palette and biomes name exists in the install', () => {
    const types = new Set(json<{ types: { id: string; texture: string | null }[] }>('zh-skin', 'terrain', 'types.json').types.filter((t) => t.texture !== null).map((t) => t.id));
    const objects = new Set(json<{ entries: { id: string }[] }>('zh-rules', 'rules', 'objects.json').entries.map((e) => e.id));
    const missing: string[] = [];
    for (const id of zh.biomes) {
      const b = loadBiome(id);
      for (const t of [...b.ground, b.worn, b.rock, ...(b.shore === undefined ? [] : [b.shore])]) if (!types.has(t.type)) missing.push(t.type);
      for (const c of zh.props[id] ?? []) for (const t of c.templates) if (!objects.has(t)) missing.push(t);
    }
    for (const t of [zh.supply.main, zh.supply.expansion]) if (!objects.has(t)) missing.push(t);
    expect(zh.biomes).toHaveLength(3);
    expect(missing).toEqual([]);
  });

  it('a generated 2-player map plays: each side has a command center and a dozer, the docks are Zero Hour supply sources, the AI builds and the harvesters deliver', async () => {
    const c = await generate('zh.temperate', 11, 2);
    const docks = c.map.objects.filter((o) => o.object === 'zh.SupplyDock');
    expect(docks.length).toBeGreaterThanOrEqual(4);
    const { world, ids, started, spawned } = worldOf(c);
    expect(spawned.byKind.supplySource).toBe(docks.length);
    expect(supplySources(world)).toBe(docks.length);
    for (const s of started) {
      expect(world.get(s.building as number)?.template.kinds).toContain('commandCenter');
      expect(s.units.length).toBeGreaterThanOrEqual(1);
    }
    const stats = new StatsTracker((t) => world.content.template(t)?.kinds ?? [], (a, b) => world.relationship(a, b));
    for (let t = 1; t <= 6 * 60 * 30; t++) stats.ingest(world.step().events as readonly SimEvent[]);
    for (const p of ids) {
      const s = stats.statsOf(p);
      expect(s.structuresBuilt, `player ${p} structures`).toBeGreaterThanOrEqual(3);
      expect(s.moneyEarned, `player ${p} supply delivered`).toBeGreaterThan(0);
    }
  }, 300_000);

  it('every generated map the Custom list offers compiles, keeps its player count, and starts every player with a command center beside Zero Hour supply', async () => {
    for (const p of GENERATED_PRESETS) {
      const c = await compile(generateMap({ settings: presetSettings(p, zh.biomes[p.biome] as string), palette: zh, biome: loadBiome(zh.biomes[p.biome] as string) }), { palette: zh });
      expect(c.map.startPositions, p.key).toHaveLength(p.players);
      expect(c.map.objects.filter((o) => o.object === 'zh.SupplyDock').length, p.key).toBeGreaterThanOrEqual(p.players * 2);
      const { world, started, spawned } = worldOf(c);
      expect(spawned.byKind.supplySource, p.key).toBeGreaterThanOrEqual(p.players * 2);
      expect(started.every((s) => world.get(s.building as number)?.template.kinds.includes('commandCenter')), p.key).toBe(true);
      expect(c.look.textures.map((t) => t.type).every((t) => t.startsWith('zh.')), p.key).toBe(true);
    }
  }, 300_000);

  it('the committed core map, retargeted to the zh palette, has Zero Hour supply docks on terrain the install has', async () => {
    const dir = join(__dirname, '../../../content/maps/core/s1-first-light');
    const files = Object.fromEntries(readdirSync(dir).map((f) => [f, new Uint8Array(readFileSync(join(dir, f)))]));
    const fixtureDoc = JSON.parse(new TextDecoder().decode(files['map.json'])) as { meta: { biome: string } };
    const retargeted = retargetSource(files, { palette: fixture, biome: loadBiome(fixtureDoc.meta.biome) }, { palette: zh, biome: loadBiome('zh.temperate') });
    const c = await compile(await decodeFolder(retargeted), { palette: zh });
    const types = new Set(json<{ types: { id: string }[] }>('zh-skin', 'terrain', 'types.json').types.map((t) => t.id));
    expect((c.look.textures as { type: string }[]).map((t) => t.type).filter((t) => !types.has(t))).toEqual([]);
    expect(c.map.objects.map((o) => o.object)).toEqual(Array(10).fill('zh.SupplyDock'));
    const { world, started } = worldOf(c);
    expect(supplySources(world)).toBe(10);
    expect(started).toHaveLength(2);
    expect(started.every((s) => world.get(s.building as number)?.template.kinds.includes('commandCenter'))).toBe(true);
  }, 120_000);

  it('without the palette it does not play: the same map made for the fixture game puts objects Zero Hour does not have, so the sim has no supply', async () => {
    const c = await generate('generic.temperate', 11, 2, fixture);
    const placed = new Set(c.map.objects.map((o) => o.object));
    const objects = new Set(json<{ entries: { id: string }[] }>('zh-rules', 'rules', 'objects.json').entries.map((e) => e.id));
    expect([...placed].filter((t) => !objects.has(t))).toEqual(['fx.SupplyDock']);
    const { world, ids } = worldOf(c);
    expect(supplySources(world)).toBe(0);
    const stats = new StatsTracker((t) => world.content.template(t)?.kinds ?? [], (a, b) => world.relationship(a, b));
    for (let t = 1; t <= 4 * 60 * 30; t++) stats.ingest(world.step().events as readonly SimEvent[]);
    expect(ids.map((p) => stats.statsOf(p).moneyEarned)).toEqual([0, 0]);
  }, 300_000);
});
